import { randomBytes } from "node:crypto";
import {
  CALENDAR_PATH,
  type Claim,
  type CommitContext,
  contentOf,
  type DiceLine,
  decideUpgrade,
  type EngineState,
  EntityFileError,
  type EntityHeader,
  type EventLine,
  engineFields,
  engineHash,
  eventSpecOf,
  type FileChange,
  fileKindOf,
  indexWrites,
  isAgentFilePath,
  isModuleOn,
  isRefusal,
  isRemoval,
  isSeq,
  isTrackedPath,
  isWritablePath,
  type Knowledge,
  knowledgePartOf,
  knowledgePath,
  LOG_VERSION,
  type LogRead,
  lastSeq,
  MAX_SEQ,
  moduleOffRefusal,
  type Noop,
  nextMirror,
  PARTED_FORMAT,
  type PerceiveWorld,
  type Plan,
  type Protected,
  parseConfig,
  parseEngine,
  parseEntityFile,
  pauseGate,
  perceive,
  protectedOf,
  type Refusal,
  readableEngine,
  readCalendar,
  refuseAgentFile,
  retiredOf,
  SESSION_PART_BYTES,
  SETUP_STATE_KEY,
  SHARED_FOLDER,
  serializeConfig,
  sessionPartPath,
  sessionPath,
  settleTold,
  setupGate,
  sortClaims,
  specWrites,
  splitKnowledge,
  stateObject,
  TRACKED_FOLDERS,
  UNDO_KEEP,
  type UndoBlob,
  undoBlobPath,
  upgradedConfigText,
  validateWrite,
  type Warning,
} from "@bardo/core";
import { Effect } from "effect";
import { type BardoError, bardoError, fromRefusal } from "./errors.ts";
import { sizeText } from "./files.ts";
import { type GuideWritten, guideSyncOf } from "./guideSync.ts";
import { sha256Hex } from "./hash.ts";
import type { IndexWrite, Journal, JournalWrite, State } from "./journal.ts";
import { type Dropped, recoveryOf } from "./recovery.ts";
import {
  DICE,
  EVENTS,
  INDEX_MADE,
  isEntityPath,
  JOURNAL,
  STATE,
  type StoreOptions,
} from "./storeBase.ts";
import type { Files } from "./storeFiles.ts";
import {
  type Loaded,
  parsedKnowledge,
  parsedLog,
  type Reader,
} from "./storeRead.ts";
import type { Repair, RepairedLog } from "./storeRepair.ts";

/** The share of a log's limit a command other than undo or repair leaves free, so undo can still run. */
const LOG_RESERVE = 1 / 64;

/**
 * Whether appending `added` lines to a log of `size` bytes would take it past `cap`, the limit
 * Bardo reads: before the journal is written, because replaying a journal appends its event too.
 */
/** The largest knowledge file a format-2 Bardo reads. */
const FORMAT_2_KNOWLEDGE = 48 * 1024;

export const logOverflows = (
  size: number,
  added: readonly string[],
  cap: number,
  command: string,
) => {
  const room =
    command === "undo" || command === "repair"
      ? cap
      : cap - Math.floor(cap * LOG_RESERVE);
  return (
    added.length > 0 &&
    size + added.reduce((n, l) => n + Buffer.byteLength(l) + 1, 0) > room
  );
};

const WATCHED: ReadonlySet<string> = new Set([
  ".bardo/state.json",
  ".bardo/events.jsonl",
  ".bardo/dice.jsonl",
]);

/**
 * The key of `.bardo/state.json` that holds the campaign's secret (hex), made once, the first time
 * a command asks for it, and kept by every later commit and undo like any key Bardo does not own
 * (state.ts). An older Bardo ignores it and keeps it.
 */
export const SECRET_STATE_KEY = "secret";
const SECRET = /^[0-9a-f]{32,128}$/;
/** The state's secret key holds something that is not a secret (a hand edit): never replaced silently. */
export const secretInvalid = (st: State) =>
  st[SECRET_STATE_KEY] !== undefined &&
  !(
    typeof st[SECRET_STATE_KEY] === "string" &&
    SECRET.test(st[SECRET_STATE_KEY])
  );

const badSecret = bardoError(
  "BAD_CAMPAIGN",
  `The "${SECRET_STATE_KEY}" key of .bardo/state.json does not hold a campaign secret (16 to 64 bytes as hex).`,
  `Put .bardo/state.json back from a backup or version control (git), or remove the "${SECRET_STATE_KEY}" key to make a new secret: claims told under the old one will not be recognised as told by the same teller.`,
);

/** What a file's header protects, or null when the text is no entity file. */
const protectionOf = (text: string): Protected | null => {
  try {
    const { header } = parseEntityFile(text);
    return header ? protectedOf(header) : null;
  } catch (e) {
    if (e instanceof EntityFileError) return null;
    throw e;
  }
};
/** A State read through `parseState` or `parseJournal` holds its engine fields, so the throw is not a way to fail: it only narrows the type. */
const engineOf = (s: State): EngineState => {
  const engine = parseEngine(s);
  if (engine === null)
    throw new RangeError("a validated state holds its engine fields");
  return engine;
};

export interface Witnessed {
  readonly ctx: CommitContext;
  readonly session: string | null;
  readonly knowledge: (holder: string) => Knowledge;
  /** The event log, read under the lock; [] unless the commit asked for it (`{ events: true }`). */
  readonly events: readonly EventLine[];
}

export interface Committed<Output = unknown> {
  readonly plan: Plan<Output>;
  readonly seq: number;
  readonly event: EventLine;
  /** The event and dice logs as they were under the lock, just before this event was written. */
  readonly before: {
    readonly events: LogRead<EventLine>;
    readonly dice: LogRead<DiceLine>;
  };
  /** AGENTS.md as the store wrote it again after the event; absent when it did not. */
  readonly guide?: GuideWritten;
}

export interface Unchanged<Output = unknown> {
  readonly noop: true;
  readonly seq: number;
  readonly output: Output;
  readonly warnings: readonly Warning[];
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const WITNESS_ROUNDS = 4;

/** A commit context that carries the engine state it was made from. */
type EngineContext = CommitContext & {
  readonly state: EngineState;
  /** The campaign secret made for this command, when its state had none (writePlan keeps it). */
  readonly minted: () => string | null;
  /** Whether the state holds a secret that is not one, and a command asked for it. */
  readonly secretInvalid: () => boolean;
};

/** Commits and the journal: the gates, the write under the lock and finishing a stopped one. */
export const commitOf = (deps: {
  readonly reader: Reader;
  readonly files: Files;
  readonly repair: Repair;
  readonly options: StoreOptions;
  readonly own: (token: string) => Effect.Effect<void, BardoError>;
  readonly withLock: <A, E, R>(
    body: (token: string) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | BardoError, R>;
}) => {
  const { reader, files, repair, options, own, withLock } = deps;
  const {
    now,
    fault,
    abs,
    reads,
    listings,
    forgetAll,
    refusedCopies,
    readsPastCopies,
    readRaw,
    onDisk,
    read,
    listRaw,
    parseEntity,
    sharedEntity,
    seenEntities,
    logCap,
    loadEntities,
    unchangedEntity,
    sawAs,
    knowledge,
    unwatched,
    eventLog,
    logs,
    setupWorld,
    state,
  } = reader;
  const {
    contained,
    mustContain,
    nonFile,
    mustBeFileOrAbsent,
    ownFilesSound,
    writeAtomic,
    remove,
    appendNew,
  } = files;
  const { logsSound, repairLogs } = repair;

  /**
   * The world event `event` is perceived in as it is decided (core perceive): the campaign as
   * the plan leaves it, read without counting among the command's reads, and the log up to and
   * including the event. Null when bardo.json does not parse (then nothing can be perceived).
   */
  const sightWorld = (
    changes: Plan<unknown>["changes"],
    before: readonly EventLine[],
    event: EventLine,
    dice: readonly DiceLine[],
  ) =>
    Effect.gen(function* () {
      const written = new Map(changes.map((c) => [c.path, contentOf(c)]));
      const textOf = (rel: string) =>
        written.has(rel)
          ? Effect.succeed(written.get(rel) ?? null)
          : readRaw(rel);
      const configText = yield* textOf("bardo.json");
      const c = configText === null ? null : parseConfig(configText);
      if (c === null || !c.ok) return null;
      const overlay = new Map<string, string | null>();
      for (const [rel, text] of written)
        if (isEntityPath(rel)) overlay.set(rel, text);
      const files = yield* loadEntities({ record: false, overlay });
      const entities = files.map;
      const claims = new Map<string, readonly Claim[]>();
      for (const id of c.config.party) {
        const held: Claim[] = [];
        for (let part = 1; ; part++) {
          const rel = knowledgePath(id, part);
          const text = yield* textOf(rel);
          if (text === null) break;
          const k = parsedKnowledge(abs(rel), text);
          if (k.ok) held.push(...k.claims);
        }
        claims.set(id, sortClaims(held));
      }
      const events = [...before, event];
      const calendar = readCalendar(
        isModuleOn(c.config, "calendar") ? yield* textOf(CALENDAR_PATH) : null,
      ).calendar;
      return {
        world: {
          config: c.config,
          entities,
          calendar,
          claimsOf: (id: string) => claims.get(id) ?? [],
          retired: retiredOf(events),
          events,
          dice,
        } satisfies PerceiveWorld,
        files,
      };
    });
  const tailSeq = Effect.gen(function* () {
    const { lines } = yield* eventLog;
    return lastSeq(lines);
  });
  // While the upgrade of a format-1 campaign commits, its steps are named upgrade-<step>, so a
  // test can stop it there without stopping the command's own commit at <step>.
  let upgrading = false;
  const step = (name: string) =>
    fault(upgrading ? `upgrade-${name}` : name).pipe(Effect.orDie);
  type Deciding<D> = (ctx: CommitContext) => D | Effect.Effect<D, BardoError>;
  const stale = (what: string) =>
    bardoError(
      "STALE",
      `${what} changed while the command ran.`,
      "Run the command again.",
    );
  /** Work done under the lock after the stale checks and before the command decides. */
  type Prepare = (token: string) => Effect.Effect<void, BardoError>;
  const nothingFirst: Prepare = () => Effect.void;

  function commit<O>(
    decide: Deciding<Plan<O> | Refusal>,
  ): Effect.Effect<Committed<O>, BardoError>;
  function commit<O, N>(
    decide: Deciding<Plan<O> | Noop<N> | Refusal>,
  ): Effect.Effect<Committed<O> | Unchanged<N>, BardoError>;
  function commit<O, N>(
    decide: Deciding<Plan<O> | Noop<N> | Refusal>,
  ): Effect.Effect<Committed<O> | Unchanged<N>, BardoError> {
    return commitAfter(nothingFirst, decide);
  }

  /**
   * Repairs the torn last line of the event and dice logs under the lock, then commits what
   * `decide` makes of the repairs (the plan that records them).
   */
  const commitRepairing = <O>(
    decide: (
      ctx: CommitContext,
      repaired: readonly RepairedLog[],
    ) => Plan<O> | Refusal,
  ): Effect.Effect<
    {
      readonly committed: Committed<O>;
      readonly repaired: readonly RepairedLog[];
    },
    BardoError
  > => {
    let repaired: readonly RepairedLog[] = [];
    const repair: Prepare = (token) =>
      repairLogs(token).pipe(
        Effect.tap((done) =>
          Effect.sync(() => {
            repaired = done;
          }),
        ),
        Effect.asVoid,
      );
    return commitAfter(repair, (ctx) => decide(ctx, repaired)).pipe(
      Effect.map((committed) => ({ committed, repaired })),
    );
  };

  /**
   * The index shards to write so the index says what each entity file holds once the plan's
   * changes are written: a file the plan writes gets the hash and header of its new text, and
   * no stamp until a later command sees it settled.
   */
  const indexAfter = (
    files: Loaded,
    changes: Plan<unknown>["changes"],
  ): IndexWrite[] => {
    const next = new Map(files.entries);
    for (const c of changes) {
      if (!isEntityPath(c.path)) continue;
      const text = contentOf(c);
      next.delete(c.path);
      if (text === null) continue;
      const shared = c.path.startsWith(`${SHARED_FOLDER}/`);
      let header: EntityHeader | null;
      try {
        header =
          (shared ? sharedEntity : parseEntity)(c.path, text)?.header ?? null;
      } catch {
        continue;
      }
      next.set(c.path, {
        path: c.path,
        hash: sha256Hex(text),
        stamp: null,
        header,
      });
    }
    return indexWrites(files.shards, next.values(), sha256Hex, INDEX_MADE);
  };

  /**
   * The plan with each holder's knowledge laid out in its parts (splitKnowledge), and bardo.json
   * moved to format 3 with the first write that needs more than a format-2 campaign holds. In
   * the same event, so undo takes both back; undo itself writes the files it kept.
   */
  const inParts = <O>(plan: Plan<O>) =>
    Effect.gen(function* () {
      if (plan.command === "undo") return { plan, moved: null };
      const changes: Plan<O>["changes"][number][] = [];
      let parted = false;
      for (const c of plan.changes) {
        const holder = c.path.startsWith("knowledge/")
          ? knowledgePartOf(c.path).holder
          : null;
        if (holder === null || isRemoval(c)) {
          changes.push(c);
          continue;
        }
        const disk: string[] = [];
        for (let part = 1; ; part++) {
          const text = yield* readRaw(knowledgePath(holder, part));
          if (text === null) break;
          disk.push(text);
        }
        for (const p of splitKnowledge(holder, c.content, disk)) {
          parted ||=
            p.part > 1 || Buffer.byteLength(p.content) > FORMAT_2_KNOWLEDGE;
          changes.push({
            path: knowledgePath(holder, p.part),
            content: p.content,
          });
        }
      }
      const at = changes.findIndex((c) => c.path === "bardo.json");
      const planned = changes[at];
      const text = !parted
        ? null
        : planned === undefined
          ? yield* readRaw("bardo.json")
          : isRemoval(planned)
            ? null
            : planned.content;
      const config = text === null ? null : parseConfig(text);
      if (!config?.ok || config.config.bardo !== 2)
        return { plan: { ...plan, changes }, moved: null };
      const moved = {
        path: "bardo.json",
        content: serializeConfig({ ...config.config, bardo: PARTED_FORMAT }),
      };
      if (at < 0) changes.push(moved);
      else changes[at] = moved;
      return { plan: { ...plan, changes }, moved: at < 0 ? moved : null };
    });

  /**
   * Writes one decided plan as event `seq`, under the lock: the gates (registry, module, setup),
   * the read-back and path checks, the journal, then the roll forward. `upgraded`: bardo.json
   * was upgraded to format 2 earlier in this commit, so a bardo.json this plan decided from the
   * old file is written at format 2.
   */
  const writePlan = <O>(
    decided: Plan<O>,
    st: State,
    seq: number,
    ctx: EngineContext,
    token: string,
    upgraded: boolean,
  ): Effect.Effect<Committed<O>, BardoError> =>
    Effect.gen(function* () {
      const before = yield* logs;
      const upgradedPlan: Plan<O> = upgraded
        ? {
            ...decided,
            changes: decided.changes.map((c) =>
              c.path === "bardo.json" && !isRemoval(c)
                ? { ...c, content: upgradedConfigText(c.content) }
                : c,
            ),
          }
        : decided;
      // a learner who witnesses a change of what learn --condition told them leaves its told time
      const { plan, moved } = yield* inParts(
        settleTold(upgradedPlan, ctx.state),
      );
      if (plan.state && !readableEngine(plan.state))
        return yield* bardoError(
          "INTERNAL_STATE",
          "The command would write a .bardo/state.json that Bardo could not read back. Nothing was changed.",
          "This is a hand edit of .bardo/state.json or a Bardo bug. Run bardo check: STATE_EDITED says the file was edited, so put back what was there (from a copy or version control); without it, unless the file was edited by hand and the edit accepted, report it at https://github.com/bardo-ttrpg/bardo-cli/issues. Running the command again with other input will not help.",
        );
      const spec = eventSpecOf(plan);
      if (spec === null)
        return yield* bardoError(
          "INTERNAL",
          `No event kind ${plan.command} is registered.`,
        );
      if (spec.module !== "core") {
        const text = yield* readRaw("bardo.json");
        const c = text === null ? null : parseConfig(text);
        if (!c?.ok)
          return yield* bardoError(
            "BAD_CAMPAIGN",
            "bardo.json cannot be read.",
            "Fix bardo.json by hand.",
          );
        if (!isModuleOn(c.config, spec.module))
          return yield* fromRefusal(moduleOffRefusal(spec.module));
      }
      const gate = yield* setupWorld;
      const waiting = setupGate(plan.command, gate, plan.data);
      if (waiting) return yield* fromRefusal(waiting);
      const paused = pauseGate(plan.command, plan.data, gate.events);
      if (paused) return yield* fromRefusal(paused);
      const mirror = nextMirror(
        gate.mirror,
        gate.logPhase,
        {
          command: plan.command,
          data: plan.data,
          undoes: plan.undoes,
        },
        gate.events,
      );
      // A campaign made before session zero keeps no mirror: it has no gate to guard.
      const { [SETUP_STATE_KEY]: _old, ...rest } = st;
      const secret = ctx.minted();
      const kept: State =
        secret === null ? st : { ...st, [SECRET_STATE_KEY]: secret };
      const mirrored: State =
        mirror === "legacy"
          ? {
              ...rest,
              ...(secret === null ? {} : { [SECRET_STATE_KEY]: secret }),
              bardo: 1,
              revision: st.revision,
              clock: st.clock,
            }
          : { ...kept, [SETUP_STATE_KEY]: mirror };
      for (const c of plan.changes) {
        // First, so a hand-named entity file (npcs/Hollis.md) is the BAD_INPUT `check`
        // warns about (ID_MISMATCH), not the gate's INTERNAL.
        if (isAgentFilePath(c.path))
          return yield* fromRefusal(refuseAgentFile(c.path));
        const unreadable = validateWrite(c.path, contentOf(c));
        if (unreadable) return yield* fromRefusal(unreadable);
        if (!isWritablePath(c.path))
          return yield* bardoError("INTERNAL", `Unsafe path ${c.path}.`);
        if (c !== moved && !specWrites(spec, fileKindOf(c.path)?.id ?? null))
          return yield* bardoError(
            "INTERNAL",
            `A ${plan.command} event may not write ${c.path}.`,
          );
        yield* mustContain(c.path);
        yield* mustBeFileOrAbsent(c.path);
      }
      for (const rel of [
        ...(plan.undoable ? [undoBlobPath(seq)] : []),
        ...(seq > UNDO_KEEP ? [undoBlobPath(seq - UNDO_KEEP)] : []),
      ]) {
        yield* mustContain(rel);
        yield* mustBeFileOrAbsent(rel);
      }
      const files: FileChange[] = [];
      const images: UndoBlob["files"][number][] = [];
      const writes: JournalWrite[] = [];
      for (const c of plan.changes) {
        const before = yield* onDisk(c.path);
        if (!sawAs(c.path, before)) return yield* stale(c.path);
        const beforeHash = before === null ? null : sha256Hex(before);
        const written = contentOf(c);
        const afterHash = written === null ? null : sha256Hex(written);
        files.push({
          path: c.path,
          before: beforeHash,
          after: afterHash,
        });
        images.push({ path: c.path, before, after: afterHash });
        writes.push({
          path: c.path,
          content: written,
          before: beforeHash,
        });
      }
      const protect = new Map<string, Protected>();
      const note = (rel: string, text: string | null) => {
        if (text === null || !isEntityPath(rel)) return;
        const p = protectionOf(text);
        if (p) protect.set(JSON.stringify(p), p);
      };
      for (const [i, c] of plan.changes.entries()) {
        note(c.path, images[i]?.before ?? null);
        note(c.path, contentOf(c));
      }
      for (const a of plan.adopt) {
        files.push({ path: a.path, before: a.hash, after: a.hash });
        note(a.path, yield* readRaw(a.path));
      }
      if (((yield* readRaw(EVENTS)) ?? "").trim() === "") {
        const named = new Set(files.map((f) => f.path));
        const found = ["bardo.json"];
        for (const folder of TRACKED_FOLDERS)
          for (const name of yield* listRaw(folder))
            found.push(`${folder}/${name}`);
        for (const rel of found) {
          if (named.has(rel) || !isTrackedPath(rel)) continue;
          const text = yield* readRaw(rel);
          if (text === null) continue;
          const h = sha256Hex(text);
          files.push({ path: rel, before: h, after: h });
          note(rel, text);
        }
      }
      const stateBefore = engineHash(ctx.state);
      const stateHashes = {
        before: stateBefore,
        after: plan.state ? engineHash(plan.state) : stateBefore,
      };
      const unseen: EventLine = {
        v: LOG_VERSION,
        seq,
        id: `ev-${seq}`,
        ts: ctx.ts,
        minute: ctx.minute,
        command: plan.command,
        summary: plan.summary,
        data: plan.data,
        files,
        rolls: plan.rolls.map((r) => r.id),
        undoes: plan.undoes,
        undoable: plan.undoable,
        ...(protect.size ? { protect: [...protect.values()] } : {}),
        state: stateHashes,
      };
      const dice: DiceLine[] = [
        ...plan.rolls.map((r) => ({
          v: LOG_VERSION,
          type: "roll" as const,
          id: r.id,
          seq,
          ts: ctx.ts,
          minute: ctx.minute,
          expr: r.expr,
          who: r.who,
          reason: r.reason,
          check: r.check,
          terms: r.terms,
          total: r.total,
          ...(r.band === undefined ? {} : { band: r.band }),
          ...(r.secretStat === undefined ? {} : { secretStat: r.secretStat }),
          ...(r.naturalBand === undefined
            ? {}
            : { naturalBand: r.naturalBand }),
          ...(r.gm === undefined ? {} : { gm: r.gm }),
          ...(r.source === undefined ? {} : { source: r.source }),
          ...(r.table === undefined ? {} : { table: r.table }),
          ...(r.entry === undefined ? {} : { entry: r.entry }),
          ...(r.effect === undefined ? {} : { effect: r.effect }),
          ...(r.mod === undefined ? {} : { mod: r.mod }),
          ...(r.modReason === undefined ? {} : { modReason: r.modReason }),
          ...(r.label === undefined ? {} : { label: r.label }),
          ...(r.seeded === undefined ? {} : { seeded: r.seeded }),
        })),
        ...plan.voids.map((id) => ({
          v: LOG_VERSION,
          type: "void" as const,
          id,
          seq,
          ts: ctx.ts,
        })),
      ];
      const seenIn = yield* sightWorld(plan.changes, gate.events, unseen, dice);
      const event: EventLine =
        seenIn === null
          ? unseen
          : { ...unseen, sights: perceive(unseen, seenIn.world) };
      const index =
        seenIn === null ? [] : indexAfter(seenIn.files, plan.changes);
      const journal: Journal = {
        v: 2,
        seq,
        writes,
        undo: plan.undoable
          ? {
              v: 1,
              seq,
              files: images,
              ...(plan.state
                ? {
                    state: {
                      before: engineFields(ctx.state),
                      after: stateHashes.after,
                    },
                  }
                : {}),
            }
          : null,
        prune: seq > UNDO_KEEP ? undoBlobPath(seq - UNDO_KEEP) : null,
        event: JSON.stringify(event),
        dice: dice.map((l) => JSON.stringify(l)),
        state: plan.state
          ? stateObject(seq, plan.state, mirrored)
          : { ...mirrored, revision: seq },
        ...(index.length ? { index } : {}),
      };
      for (const [rel, added] of [
        [EVENTS, [journal.event]],
        [DICE, journal.dice],
      ] as const) {
        const size = Buffer.byteLength((yield* readRaw(rel)) ?? "");
        if (logOverflows(size, added, logCap, plan.command))
          return yield* bardoError(
            "TOO_LARGE",
            `${rel} would pass its ${sizeText(logCap)} limit, past which Bardo cannot open the campaign. Nothing was changed.`,
            "Bardo keeps the whole log and does not trim it. bardo undo --gm still works. To go on, start the next chapter in a new campaign folder (bardo init) and copy this one's world files into it.",
          );
      }
      yield* own(token);
      yield* writeAtomic(JOURNAL, JSON.stringify(journal));
      yield* step("journal");
      yield* rollForward(journal, token);
      options.onCommit?.({ seq, command: plan.command });
      return { plan, seq, event, before } satisfies Committed<O>;
    });

  const { guideBlocks, syncGuide } = guideSyncOf({
    readRaw,
    own,
    writeAtomic,
  });

  const {
    rollForward,
    pendingJournal,
    journalIssue,
    recoverJournal,
    recover,
    recoverKeepingEdits,
  } = recoveryOf({
    onDisk,
    abs,
    own,
    writeAtomic,
    remove,
    step,
    state,
    appendNew,
    readRaw,
    contained,
    nonFile,
    syncGuide,
    withLock,
    ownFilesSound,
    logsSound,
    parsedLog,
    engineOf,
    INDEX_MADE,
    JOURNAL,
    STATE,
    EVENTS,
    DICE,
  });

  const afterCommit = <O>(done: Committed<O>, token: string) =>
    Effect.gen(function* () {
      for (const rel of WATCHED) reads.delete(rel);
      const { plan } = done;
      const spec = eventSpecOf(plan);
      const guided =
        spec?.guide === "write"
          ? yield* syncGuide({
              always: true,
              force: plan.data.forced === true,
              seq: done.seq,
              token,
            })
          : plan.changes.some((c) => c.path === "bardo.json")
            ? yield* syncGuide({
                always: false,
                force: spec?.guide === "switch" && plan.data.force === true,
                seq: done.seq,
                token,
              })
            : null;
      return guided === null
        ? done
        : "kept" in guided
          ? { ...done, guide: guided }
          : {
              ...done,
              plan: { ...plan, warnings: [...plan.warnings, guided] },
            };
    });

  /**
   * Upgrades a format-1 campaign to format 2 as its own event, before the first command that
   * changes it (never before an undo, which may take the upgrade back). False when there is
   * nothing to upgrade. The test seams stop it as upgrade-<step>, not <step>, which stops the
   * command's own commit.
   */
  const upgradeFirst = (
    st: State,
    seq: number,
    ctx: EngineContext,
    token: string,
  ) =>
    Effect.gen(function* () {
      const text = yield* readRaw("bardo.json");
      const up = text === null ? null : decideUpgrade(text);
      if (up === null || text === null) return false;
      if (!reads.has("bardo.json")) reads.set("bardo.json", text);
      upgrading = true;
      yield* writePlan(up, st, seq, ctx, token, false).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            upgrading = false;
          }),
        ),
      );
      reads.set("bardo.json", yield* readRaw("bardo.json"));
      return true;
    });

  /** What check --fix's repairing commit left out of files edited by hand since a command stopped. */
  const droppedByRepair: Dropped[] = [];

  function commitAfter<O>(
    prepare: Prepare,
    decide: Deciding<Plan<O> | Refusal>,
  ): Effect.Effect<Committed<O>, BardoError>;
  function commitAfter<O, N>(
    prepare: Prepare,
    decide: Deciding<Plan<O> | Noop<N> | Refusal>,
  ): Effect.Effect<Committed<O> | Unchanged<N>, BardoError>;
  function commitAfter<O, N>(
    prepare: Prepare,
    decide: Deciding<Plan<O> | Noop<N> | Refusal>,
  ): Effect.Effect<Committed<O> | Unchanged<N>, BardoError> {
    // check --fix repairs a torn line (prepare) before it finishes a stopped command, whose
    // lines would bury it; every other command refuses a damaged log (#73)
    const repairing = prepare !== nothingFirst;
    return Effect.gen(function* () {
      if (!repairing) yield* recover;
      return yield* withLock((token) =>
        Effect.gen(function* () {
          yield* ownFilesSound;
          if (repairing) yield* prepare(token);
          const leftover = yield* pendingJournal;
          if (leftover) {
            yield* logsSound(leftover);
            droppedByRepair.push(
              ...(yield* recoverJournal(leftover, token, repairing)),
            );
          }
          if (!repairing) yield* logsSound(null);
          for (const [rel, seen] of reads)
            if (
              !(repairing && WATCHED.has(rel)) &&
              (yield* readRaw(rel)) !== seen
            )
              return yield* stale(rel);
          for (const [rel, seen] of seenEntities)
            if (!reads.has(rel) && !(yield* unchangedEntity(rel, seen)))
              return yield* stale(rel);
          for (const [folder, names] of listings)
            if ((yield* listRaw(folder)).join("/") !== names)
              return yield* stale(`The folder ${folder}/`);
          const st = yield* state;
          const seq = Math.max(yield* tailSeq, st.revision) + 1;
          if (!isSeq(seq))
            return yield* bardoError(
              "BAD_CAMPAIGN",
              `The campaign has used its last event number (${MAX_SEQ}).`,
              "The event log or .bardo/state.json was edited by hand: run bardo check.",
            );
          const ctx = contextAt(st, seq);
          const d = decide(ctx);
          const decided = Effect.isEffect(d) ? yield* d : d;
          // what the commit decides from now on (the gates, the sights, the writes) reads anew
          forgetAll();
          if (ctx.secretInvalid()) return yield* badSecret;
          if (isRefusal(decided)) return yield* fromRefusal(decided);
          if ("noop" in decided)
            return {
              noop: true as const,
              seq: st.revision,
              output: decided.output,
              warnings: decided.warnings ?? [],
            } satisfies Unchanged<N>;
          const blocked = yield* guideBlocks(decided);
          if (blocked) return yield* fromRefusal(blocked);
          const upgraded =
            eventSpecOf(decided)?.upgradesFirst !== false
              ? yield* upgradeFirst(st, seq, ctx, token)
              : false;
          if (!upgraded)
            return yield* afterCommit(
              yield* writePlan(decided, st, seq, ctx, token, false),
              token,
            );
          // The upgrade took this number: decide again at the next one, from the upgraded files.
          const st2 = yield* state;
          const ctx2 = contextAt(st2, seq + 1);
          const d2 = decide(ctx2);
          const again = Effect.isEffect(d2) ? yield* d2 : d2;
          forgetAll();
          if (ctx2.secretInvalid()) return yield* badSecret;
          if (isRefusal(again)) return yield* fromRefusal(again);
          if ("noop" in again)
            return {
              noop: true as const,
              seq: st2.revision,
              output: again.output,
              warnings: again.warnings ?? [],
            } satisfies Unchanged<N>;
          return yield* afterCommit(
            yield* writePlan(again, st2, seq + 1, ctx2, token, true),
            token,
          );
        }),
      );
    });
  }

  const contextAt = (st: State, seq: number): EngineContext => {
    const date = now();
    const stored = st[SECRET_STATE_KEY];
    const invalid = secretInvalid(st);
    let asked = false;
    let minted: string | null = null;
    return {
      seq,
      ts: date.toISOString(),
      today: dayOf(date),
      minute: st.clock,
      state: engineOf(st),
      secret: () => {
        if (invalid) {
          asked = true;
          return "";
        }
        if (typeof stored === "string") return stored;
        minted ??= randomBytes(16).toString("hex");
        return minted;
      },
      minted: () => minted,
      secretInvalid: () => asked,
    };
  };

  const commitProbed = <O, N>(
    decide: Deciding<Plan<O> | Noop<N> | Refusal>,
  ): Effect.Effect<Committed<O> | Unchanged<N>, BardoError> =>
    Effect.gen(function* () {
      // it decides, and may answer, without the lock: a GM-only copy of an id refuses it as it
      // refuses a command that writes
      if (readsPastCopies())
        yield* loadEntities({ record: false, strict: true }).pipe(
          Effect.tapError(refusedCopies),
        );
      const probed = yield* unwatched(
        Effect.gen(function* () {
          const known = yield* Effect.result(
            Effect.gen(function* () {
              const st = yield* state;
              return contextAt(st, Math.max(yield* tailSeq, st.revision) + 1);
            }),
          );
          const ctx =
            known._tag === "Success"
              ? known.success
              : contextAt({ bardo: 1, revision: 0, clock: 0 }, 1);
          const d = decide(ctx);
          return Effect.isEffect(d) ? yield* d : d;
        }),
      );
      if (isRefusal(probed)) return yield* fromRefusal(probed);
      if ("noop" in probed)
        return {
          noop: true as const,
          seq: (yield* state).revision,
          output: probed.output,
          warnings: probed.warnings ?? [],
        } satisfies Unchanged<N>;
      return yield* commit(decide);
    });

  function commitWitnessed<O>(
    decide: (witnessed: Witnessed) => Plan<O> | Refusal,
    opts?: { readonly events?: boolean },
  ): Effect.Effect<Committed<O>, BardoError>;
  function commitWitnessed<O, N>(
    decide: (witnessed: Witnessed) => Plan<O> | Noop<N> | Refusal,
    opts?: { readonly events?: boolean },
  ): Effect.Effect<Committed<O> | Unchanged<N>, BardoError>;
  function commitWitnessed<O, N>(
    decide: (witnessed: Witnessed) => Plan<O> | Noop<N> | Refusal,
    opts: { readonly events?: boolean } = {},
  ): Effect.Effect<Committed<O> | Unchanged<N>, BardoError> {
    return commit((ctx) =>
      Effect.gen(function* () {
        // today's session log goes on in its latest part, or a new one once that is full, so
        // no write makes a log its readers refuse
        const parts = (yield* listRaw("sessions")).flatMap((n) => {
          if (n === `${ctx.today}.md`) return [1];
          const m = /^(\d{4}-\d{2}-\d{2})-(\d+)\.md$/.exec(n);
          return m && m[1] === ctx.today ? [Number(m[2])] : [];
        });
        let part = Math.max(1, ...parts);
        let session = yield* read(sessionPartPath(ctx.today, part));
        if (
          session !== null &&
          Buffer.byteLength(session, "utf8") >= SESSION_PART_BYTES
        ) {
          part++;
          session = yield* read(sessionPartPath(ctx.today, part));
        }
        const partPath = sessionPartPath(ctx.today, part);
        const inPart = (
          d: Plan<O> | Noop<N> | Refusal,
        ): Plan<O> | Noop<N> | Refusal =>
          part > 1 && "changes" in d
            ? {
                ...d,
                changes: d.changes.map((c) =>
                  c.path === sessionPath(ctx.today)
                    ? { ...c, path: partPath }
                    : c,
                ),
              }
            : d;
        const events = opts.events ? (yield* logs).events.lines : [];
        const loaded = new Map<string, Knowledge>();
        for (let round = 0; round < WITNESS_ROUNDS; round++) {
          const missing = new Set<string>();
          const decided = decide({
            ctx,
            session,
            events,
            knowledge: (holder) => {
              const k = loaded.get(holder);
              if (k) return k;
              missing.add(holder);
              return {
                path: knowledgePath(holder),
                holder,
                text: null,
                claims: [],
              };
            },
          });
          if (missing.size === 0) return inPart(decided);
          for (const h of missing) loaded.set(h, yield* knowledge(h));
        }
        return yield* bardoError(
          "INTERNAL",
          "Knowledge kept changing while deciding.",
        );
      }),
    );
  }

  /**
   * `check --fix`: AGENTS.md written again when it was left behind the modules that are on (a
   * command stopped between its event and the guide, GUIDE_STALE). Hand edits leave it as it
   * is, with the warning. "written" when it wrote the file.
   */
  const repairGuide = Effect.suspend(() =>
    withLock((token) =>
      Effect.gen(function* () {
        const st = yield* state;
        return yield* syncGuide({
          always: false,
          force: false,
          seq: st.revision,
          token,
        });
      }),
    ),
  );

  /** `check --fix`: upgrades a format-1 campaign as its own event; Unchanged when it is not one. */
  const upgrade = Effect.suspend(() =>
    commit((_ctx) =>
      readRaw("bardo.json").pipe(
        Effect.map(
          (text) =>
            (text === null ? null : decideUpgrade(text)) ?? {
              noop: true as const,
              output: null,
            },
        ),
      ),
    ),
  );

  /**
   * `body` under the campaign's lock, waiting for a running command like any other: what it
   * reads, no commit is half way through (check, #74). It finishes no stopped command.
   */
  const locked = <A, E, R>(body: Effect.Effect<A, E, R>) =>
    withLock(() => body);

  return {
    locked,
    recover,
    recoverKeepingEdits,
    journalIssue,
    repairGuide,
    upgrade,
    commit,
    commitRepairing,
    commitProbed,
    commitWitnessed,
    droppedByRepair: Effect.sync(() => droppedByRepair.splice(0)),
  };
};
