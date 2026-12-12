import {
  ATLAS_PATH,
  beliefWithoutTruthWarnings,
  type CheckedText,
  type CheckInput,
  type CheckReport,
  CLUES_DIR,
  type Claim,
  checkCampaign,
  clockWarnings,
  decideAccept,
  defaultEngine,
  type Entity,
  ERROR_CODES,
  type ErrorCode,
  type EventLine,
  eventContext,
  type Issue,
  imageMatches,
  isCurrentGuide,
  isEntityPath,
  isModuleOn,
  isRecord,
  isRefusedPath,
  itemWarnings,
  kindForFolder,
  knowledgePath,
  knownSets,
  lastSeq,
  lastTouches,
  limitsNotices,
  lineWarnings,
  MAX_CLAIMS_PER_HOLDER,
  MAX_KNOWLEDGE_FILE_BYTES,
  minutesPerDay,
  modulesOn,
  NOTES_HEADING,
  namedInLog,
  openMainQuest,
  PACK_PATH,
  PLAY_SESSIONS_DIR,
  parseAtlas,
  parseClue,
  parseConfig,
  parseDiceLine,
  parseEngine,
  parseEventLine,
  parseLog,
  parsePlaySession,
  parseQuests,
  parseTableFile,
  parseThread,
  plan,
  profileWarnings,
  QUESTS_PATH,
  type Quest,
  questIssues,
  questVisible,
  refusedShown,
  SESSION_ZERO_PATH,
  SHARED_FOLDER,
  type StoryParse,
  seenSince,
  seenStalls,
  sessionZeroIssues,
  setupRecordIssues,
  sightLogOf,
  standingAt,
  stateEditedAt,
  THREADS_DIR,
  TRACKED_FOLDERS,
  storyIssues as threadIssues,
  threadPath,
  tolerantEntities,
  UNDO_KEEP,
  type UndoBlob,
  undoBlobPath,
  undoneSeqs,
  unreadOf,
  type Warning,
} from "@bardo/core";
import { Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { type BardoError, bardoError } from "../errors.ts";
import { sizeText } from "../files.ts";
import { sha256Hex } from "../hash.ts";
import { checkPartyLens } from "../lens.ts";
import { erased, type Success } from "../output.ts";
import {
  type RepairedLog,
  SECRET_STATE_KEY,
  type Store,
  secretInvalid,
} from "../store.ts";
import {
  GUIDE_PATH,
  guideBody,
  POINTER_FILES,
  readGuideFile,
} from "../templates/guide.ts";
import { limitsOfCampaign } from "./safetyLines.ts";
import {
  calendarOf,
  gmMark,
  open,
  openUnrecovered,
  partySeen,
  partySightLog,
  run,
} from "./shared.ts";

/**
 * check's report: checkCampaign over what can be read, with errors first for what makes every
 * changing command refuse: Bardo's own .bardo files (a link, a hard-linked log), a log over its
 * ceiling, a folder linked out of the campaign. Their messages name only Bardo's own folders
 * and files, never what lies outside. When a folder or a log could not be read, the party view
 * also lacks the protections they carry, so the party report holds those errors alone, a file
 * whose name only it could hide (a table, a thread or clue, an entity's or its knowledge) named by
 * its kind alone (refusedShown).
 */
const campaignReport = (store: Store, gm: boolean) =>
  Effect.gen(function* (): Effect.fn.Return<CheckReport, BardoError> {
    const refused: { code: string; message: string; path?: string }[] = [];
    const refusedPaths: string[] = [];
    const contentRefused = new Set<object>();
    const note = (e: BardoError, path?: string, content = false) => {
      // Bardo's own files and folders have messages that name nothing of the campaign
      const issue = issueOf(e, gm || !content);
      if (!refused.some((r) => r.message === issue.message)) {
        const one = path === undefined ? issue : { ...issue, path };
        refused.push(one);
        if (content) contentRefused.add(one);
      }
    };
    const configText = yield* store.read("bardo.json");
    const files: CheckInput["files"][number][] = [];
    for (const folder of TRACKED_FOLDERS) {
      // a folder inside a refused one is refused with it: its BAD_FILE says it all
      if (isRefusedPath(refusedPaths, `${folder}/`)) continue;
      const listed = yield* Effect.result(store.listMarkdown(folder));
      if (listed._tag === "Failure") {
        if (listed.failure.code !== "BAD_FILE") return yield* listed.failure;
        note(listed.failure, undefined, true);
        refusedPaths.push(`${folder}/`);
        continue;
      }
      for (const name of listed.success) {
        const rel = `${folder}/${name}`;
        const read = yield* Effect.result(store.read(rel));
        if (read._tag === "Failure") {
          if (read.failure.code !== "BAD_FILE") return yield* read.failure;
          note(read.failure, rel, true);
          refusedPaths.push(rel);
          continue;
        }
        const text = read.success;
        if (text !== null)
          files.push({ path: rel, text, hash: sha256Hex(text) });
      }
    }
    if (configText !== null)
      files.push({
        path: "bardo.json",
        text: configText,
        hash: sha256Hex(configText),
      });
    const logs = yield* Effect.result(store.logs);
    if (logs._tag === "Failure") {
      if (logs.failure.code !== "BAD_FILE") return yield* logs.failure;
      note(logs.failure);
    }
    // a folder Bardo may not write into: every command that writes there fails. It names only
    // the folder, and leaves everything readable, so the report goes on.
    const unwritable: typeof refused = (yield* store.unwritableFolders).map(
      (e) => issueOf(e, true),
    );
    // a file or folder of the campaign's own content that cannot be read leaves no trace in a
    // party view, which cannot tell whether it is the party's to see (the GM view names it)
    const own = refused.filter((r) => !contentRefused.has(r));
    if (own.length && !gm)
      return {
        // the same refusal shown alike once: how many files of a kind fail is no count for the party
        errors: [...own.map(refusedShown), ...unwritable].filter(
          (e, i, all) =>
            all.findIndex(
              (o) =>
                o.code === e.code &&
                o.message === e.message &&
                o.path === e.path,
            ) === i,
        ),
        warnings: [],
        counts: {},
        handEdits: [],
        gmTablePaths: [],
      };
    for (const e of yield* store.ownFileProblems) note(e);
    const { events, dice } =
      logs._tag === "Success"
        ? logs.success
        : {
            events: parseLog("", parseEventLine),
            dice: parseLog("", parseDiceLine),
          };
    const packText = yield* store.read(PACK_PATH);
    const partyKnowledge = gm ? null : yield* partyKnown(store);
    const checked = checkCampaign({
      configText,
      files,
      events,
      dice,
      packText,
      gm,
      refused: refusedPaths,
      ...(partyKnowledge === null
        ? {}
        : {
            seen: yield* partySeen(store, true),
            partyKnown: partyKnowledge.ctx.ids,
          }),
    } satisfies CheckInput);
    // a log that cannot be read is reported, never counted as empty (#125)
    const {
      events: _events,
      rolls: _rolls,
      voided: _voided,
      rerolls: _rerolls,
      ...unlogged
    } = checked.counts;
    const report =
      logs._tag === "Success" ? checked : { ...checked, counts: unlogged };
    const story = yield* storyIssues(store, files, gm, refusedPaths);
    const state = yield* stateIssues(
      store,
      events.lines,
      gm,
      partyKnowledge?.ctx.seen ?? new Set(),
    );
    const secret = gm ? yield* secretIssues(store) : [];
    const party = partyKnowledge && partyCounts(partyKnowledge, report.counts);
    const ctx = party && {
      ...party.ctx,
      tables: new Set(
        files
          .filter((f) => /^tables\/[^/]+\.md$/.test(f.path))
          .filter((f) => {
            const t = parseTableFile(f.text);
            return t.ok && !t.table.gm && !report.gmTablePaths.includes(f.path);
          })
          .map((f) => f.path),
      ),
    };
    const view = (list: readonly Issue[]) =>
      ctx
        ? list.flatMap((i) => {
            const v = partyIssue(i, ctx);
            return v === null ? [] : [v];
          })
        : list;
    const logSize = gm ? yield* logIssues(store) : [];
    return {
      ...report,
      counts: party ? party.counts : report.counts,
      handEdits: ctx
        ? report.handEdits.filter((h) => pathShown(h.path, ctx))
        : report.handEdits,
      errors: view([
        ...refused.filter((r) => gm || !contentRefused.has(r)),
        ...unwritable,
        ...report.errors,
        ...story.errors,
      ]),
      warnings: view([
        ...report.warnings,
        ...story.warnings,
        ...state,
        ...secret,
        ...logSize,
        ...(yield* guideIssues(store, configText)),
        ...(yield* pointerIssues(store)),
      ]),
    };
  });

/**
 * How many of the latest events check looks over for STATE_EDITED and UNDO_EDITED, and whose undo
 * images it reads: each may be large.
 */
const STATE_CHECK_EVENTS = 25;

/**
 * STATE_EDITED when .bardo/state.json changed outside Bardo within the latest STATE_CHECK_EVENTS
 * events, as the state hashes they log show it (and, for an event logged before Bardo logged
 * them, its undo image; stateEditedAt): what makes undo refuse, and what INTERNAL_STATE's hint
 * sends the agent here to find (review m10-fixes-5 P3-2). An older edit is no longer reported,
 * nor one check --accept adopted. UNDO_EDITED for each of those events' images, of an event not
 * undone, that does not hold what the log says its event changed (imageMatches), which undo
 * refuses to restore (BAD_UNDO, #73). None while a stopped command's journal waits
 * (PENDING_RECOVERY), whose state the next command rewrites.
 */
const stateIssues = (
  store: Store,
  events: readonly EventLine[],
  gm: boolean,
  seen: ReadonlySet<number>,
) =>
  Effect.gen(function* () {
    // a stopped command's journal is not yet in the log: its state is Bardo's, not a hand edit
    if ((yield* store.journalIssue(false)) !== null) return [];
    if (events.length === 0) return [];
    const last = lastSeq(events);
    const read = new Map<number, UndoBlob | null>();
    for (const e of events) {
      const seq = e.undoes ?? e.seq;
      if (
        seq <= last - Math.min(UNDO_KEEP, STATE_CHECK_EVENTS) ||
        read.has(seq)
      )
        continue;
      const blob = yield* Effect.result(store.undoBlob(seq));
      read.set(seq, blob._tag === "Success" ? blob.success : null);
    }
    const bySeq = new Map(events.map((e) => [e.seq, e]));
    // the image of an event already undone is one undo no longer restores
    const undone = undoneSeqs(events);
    const edited = [...read].flatMap(([seq, blob]) => {
      const e = bySeq.get(seq);
      return blob === null ||
        e === undefined ||
        // a party view reports only the images of events it saw: a hidden event's is no news
        (!gm && !seen.has(seq)) ||
        undone.has(seq) ||
        imageMatches(e, blob)
        ? []
        : [
            {
              code: "UNDO_EDITED",
              // a party's view names no event number: a hidden event would move it (#96)
              message: gm
                ? `The undo image of event ${seq} was changed outside Bardo: it does not hold what the event log says the event changed, so undo will not take event ${seq} back (BAD_UNDO). Put back what was there (from a copy or version control).`
                : "The undo image of an event was changed outside Bardo: it does not hold what the event log says the event changed, so undo will not take that event back (BAD_UNDO). Put back what was there (from a copy or version control).",
              path: gm ? undoBlobPath(seq) : ".bardo/undo",
            },
          ];
    });
    const st = yield* Effect.result(store.state);
    const engine = st._tag === "Success" ? parseEngine(st.success) : null;
    if (engine === null) return edited;
    // the same window as the images: an edit further back is not worth putting back (PR #103)
    const latest = events.filter(
      (e) => e.seq > last - Math.min(UNDO_KEEP, STATE_CHECK_EVENTS),
    );
    const at = stateEditedAt(latest, (seq) => read.get(seq) ?? null, engine);
    return at === null
      ? edited
      : [
          ...edited,
          {
            code: "STATE_EDITED",
            message: `This file was changed outside Bardo${gm ? (at.before === null ? " after the last event" : ` before event ${at.before}`) : ""}: it is not the state the event log says Bardo left. Put back what was there (from a copy or version control); until then undo may refuse (UNDO_CONFLICT), and a command may refuse with INTERNAL_STATE. To keep the edit instead, run bardo check --accept: undo still cannot go back past it.`,
            path: ".bardo/state.json",
          },
        ];
  });

const LOG_WARN_SHARE = 0.8;

/** LOG_NEARLY_FULL (GM view only: a log's size says how much happened out of sight). */
const logIssues = (store: Store) =>
  Effect.gen(function* () {
    const found: { code: string; message: string; path: string }[] = [];
    for (const path of [".bardo/events.jsonl", ".bardo/dice.jsonl"]) {
      const text = yield* Effect.result(store.readRaw(path));
      if (text._tag !== "Success") continue;
      const bytes = Buffer.byteLength(text.success ?? "");
      if (bytes > store.logCap * LOG_WARN_SHARE)
        found.push({
          code: "LOG_NEARLY_FULL",
          message: `${path} holds ${sizeText(bytes)} of the ${sizeText(store.logCap)} Bardo reads. Close to the limit, commands that change the campaign are refused (TOO_LARGE); bardo undo still works. Bardo does not trim a log: start the next chapter in a new campaign folder (bardo init) and copy this one's world files into it.`,
          path,
        });
    }
    return found;
  });

/** SECRET_INVALID (GM view only): the campaign secret in state.json is not one, so a telling would be refused. */
const secretIssues = (store: Store) =>
  Effect.gen(function* () {
    const st = yield* Effect.result(store.state);
    return st._tag === "Success" && secretInvalid(st.success)
      ? [
          {
            code: "SECRET_INVALID",
            message: `The "${SECRET_STATE_KEY}" key of .bardo/state.json does not hold a campaign secret, so a command that needs it (tell, distrust of a teller, any command that makes an id) is refused with BAD_CAMPAIGN. Put the file back from a backup or version control, or remove the key to make a new secret: claims told under the old one will not be recognised as told by the same teller.`,
            path: ".bardo/state.json",
          },
        ]
      : [];
  });

/**
 * The counts a player view of check prints: the entities the party knows of, the claims its
 * members hold, and the events its sight log holds (#96), never how many there are in all, which
 * a hidden add, a hidden roll or an NPC's knowledge would move (review m10, noninterference).
 * Without a party lens none of the three is shown.
 */
const partyKnown = (store: Store) =>
  Effect.map(Effect.result(partyContext(store)), (r) => ({
    ctx: r._tag === "Success" ? r.success : NO_PARTY,
  }));

const partyCounts = (
  { ctx }: { readonly ctx: PartyContext },
  counts: CheckReport["counts"],
) => {
  const { entities: _all, claims: _held, events: _logged, ...rest } = counts;
  return {
    counts: ctx.shown ? { ...ctx.shown, ...rest } : rest,
    ctx,
  };
};

interface PartyContext {
  readonly shown: {
    readonly entities: number;
    readonly claims: number;
    readonly events: number;
  } | null;
  readonly paths: ReadonlySet<string>;
  readonly ids: ReadonlySet<string>;
  readonly hidden: RegExp | null;
  readonly tables: ReadonlySet<string>;
  /** What the party's events and claims name, and where its characters stand: known without any file. */
  readonly named: ReadonlySet<string>;
  /** The numbers of the events the party saw a line of. */
  readonly seen: ReadonlySet<number>;
}
const NO_PARTY: PartyContext = {
  shown: null,
  paths: new Set(),
  ids: new Set(),
  hidden: null,
  tables: new Set(),
  named: new Set(),
  seen: new Set(),
};

const WITHHELD_TEXT =
  "A campaign file has a problem: bardo check --gm names it.";
const ENTITY_FILE_ISSUE = "ENTITY_FILE_ISSUE";
/** Issues whose message holds event numbers, which are numbered per view (#96). */
const WITHHELD_CODES: ReadonlySet<string> = new Set(["LOG_BEHIND_STATE"]);

/** Files that name no entity and no hidden story: a party view may show an issue about them. */
const PARTY_SAFE_FILE =
  /^(?:bardo\.json|story\/(?:session-zero|limits|players)\.md|AGENTS\.md|CLAUDE\.md|GEMINI\.md|README\.md|\.bardo\/[^/]+|rules\/(?:world\/)?[^/]+)$/;

const hiddenTerms = (
  all: ReadonlyMap<
    string,
    {
      readonly header: {
        readonly name: string;
        readonly aliases?: readonly string[];
      };
    }
  >,
  ids: ReadonlySet<string>,
) => {
  const terms = [...all]
    .filter(([id]) => !ids.has(id))
    .flatMap(([id, e]) => [
      id,
      id.replace(/-/g, " "),
      e.header.name,
      ...(e.header.aliases ?? []),
    ])
    .filter((t) => t.length >= 1)
    .map((t) => t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return terms.length === 0
    ? null
    : new RegExp(
        `(?<![\\p{L}\\p{N}])(?:${terms.join("|")})(?![\\p{L}\\p{N}])`,
        "iu",
      );
};

const QUEST_PARTY_CODES: ReadonlySet<string> = new Set([
  "NO_MAIN_QUEST",
  "MAIN_QUEST_EXISTS",
  "QUEST_NO_NEXT_STEP",
  "QUEST_STALLED",
  "QUEST_DEADLINE_NEAR",
  "QUEST_DEADLINE_PASSED",
]);

/** Issues whose message holds only the file's own id and counts, never another entity's id. */
const safeIssue = (i: Issue) =>
  i.code === "ORACLE_TABLE_MISSING" ||
  (i.path === QUESTS_PATH && QUEST_PARTY_CODES.has(i.code)) ||
  (i.code === "THREAD_STALLED" &&
    /^story\/threads\/[^/]+\.md$/.test(i.path ?? ""));

/** A file that does not read, of an entity the party's own events, claims or characters name. */
const unreadKnown = (i: Issue, ctx: PartyContext) => {
  const m = /^(?:characters|npcs|places|things)\/([^/]+)\.md$/.exec(
    i.path ?? "",
  );
  return i.code === "BAD_FILE" && m !== null && ctx.named.has(m[1] ?? "");
};

const pathShown = (path: string, ctx: PartyContext) =>
  ctx.tables.has(path) ||
  ctx.paths.has(path) ||
  PARTY_SAFE_FILE.test(path) ||
  (path.startsWith("knowledge/") &&
    path.endsWith(".md") &&
    ctx.ids.has(path.slice("knowledge/".length, -".md".length)));

/**
 * A party view shows an issue only when its path is none or a file the party may know (pathShown).
 * A problem in any other file leaves no trace there: no placeholder, no count, no code. An issue
 * from a known entity file, or one that names an entity the party does not know, keeps its path
 * (when it has one) and nothing else, as generic text; HAND_EDIT's own text is fixed.
 */
const partyIssue = (i: Issue, ctx: PartyContext): Issue | null => {
  const shown =
    i.path === undefined ||
    pathShown(i.path, ctx) ||
    safeIssue(i) ||
    unreadKnown(i, ctx);
  if (!shown) return null;
  if (i.code === "HAND_EDIT") return i;
  const entity = i.path !== undefined && isEntityPath(i.path);
  // a message of a template on a file that names no entity holds no campaign text: a word of
  // a hidden name in it ("line", "rule") is no reason to withhold it; a path is never scanned
  const template =
    (i.path !== undefined &&
      (PARTY_SAFE_FILE.test(i.path) || ctx.tables.has(i.path))) ||
    safeIssue(i);
  const tainted =
    !template &&
    Object.entries(i).some(
      ([k, v]) =>
        k !== "path" &&
        typeof v === "string" &&
        (ctx.hidden?.test(v.toLowerCase()) ?? false),
    );
  if (!entity && !tainted && !WITHHELD_CODES.has(i.code)) return i;
  if (i.path === undefined && !WITHHELD_CODES.has(i.code)) return null;
  return {
    code: WITHHELD_CODES.has(i.code) ? i.code : ENTITY_FILE_ISSUE,
    message: WITHHELD_TEXT,
    ...(i.path === undefined ? {} : { path: i.path }),
  };
};

const partyContext = (store: Store) =>
  Effect.gen(function* () {
    // a file the store refuses is read as absent: the party's counts are those of the rest
    const party = yield* checkPartyLens(store);
    const config = yield* Effect.result(store.config);
    if (party === null) return NO_PARTY;
    const logs = yield* Effect.result(store.logs);
    if (logs._tag === "Failure")
      return { ...NO_PARTY, hidden: hiddenTerms(party.entities, new Set()) };
    const { clock } = parseEngine(yield* store.state) ?? defaultEngine;
    const { calendar } = yield* calendarOf(store);
    const claims = (party.claims as readonly Claim[]).filter(
      (c) => party.lens.viewers.includes(c.holder) && !c.gmOnly,
    );
    const events = logs.success.events.lines;
    const standing = standingAt(party.entities, calendar, clock);
    const { known, nameOnly } = knownSets(
      {
        entities: standing,
        events,
        context: eventContext(events, claims),
        claims,
      },
      party.lens,
    );
    // the party's event count: only the events it saw a line of (#96), as its history numbers
    // them, with all of its claims read for old events, as partySightLog does (commands/shared.ts)
    const thatLog = sightLogOf(party.lens, {
      events,
      dice: logs.success.dice.lines,
      claims: party.claims as readonly Claim[],
    });
    const ids = new Set([...known].filter((id) => !nameOnly.has(id)));
    return {
      shown: {
        entities: known.size,
        claims: claims.length,
        events: thatLog.filter((e) => e.sight.line !== null).length,
      },
      ids,
      paths: new Set(
        [...ids].flatMap((id) => {
          const e = standing.get(id);
          return e ? [e.path] : [];
        }),
      ),
      hidden: hiddenTerms(party.entities, ids),
      tables: new Set<string>(),
      seen: new Set(
        thatLog.filter((e) => e.sight.line !== null).map((e) => e.seq),
      ),
      named: new Set([
        ...(config._tag === "Success" ? config.success.party : []),
        ...namedInLog(thatLog),
        ...claims.flatMap((c) =>
          c.about.kind === "place" || c.about.kind === "name"
            ? [c.about.id]
            : [],
        ),
        ...party.lens.viewers.flatMap((v) => {
          const at = party.entities.get(v)?.header.at;
          return at === null || at === undefined ? [] : [at];
        }),
      ]),
    } satisfies PartyContext;
  });

/** CLAUDE.md or GEMINI.md missing: a warning, never an error, as the owner may have left it out. */
const pointerIssues = (store: Store) =>
  Effect.gen(function* () {
    const issues = [];
    for (const [file, agent] of POINTER_FILES)
      if ((yield* store.readRaw(file)) === null)
        issues.push({
          code: "POINTER_MISSING",
          message: `${file} is missing, so ${agent} loads no guide: run bardo guide --write, which writes it again and never over one that is there. Ignore this if you left it out on purpose.`,
          path: file,
        });
    return issues;
  });

/**
 * A guide Bardo wrote for other modules than the ones on now (a command stopped before it wrote
 * AGENTS.md again, or it was left because of hand edits), or none at all: GUIDE_STALE.
 */
const guideIssues = (store: Store, configText: string | null) =>
  Effect.gen(function* () {
    const c = configText === null ? null : parseConfig(configText);
    const text = yield* store.readRaw(GUIDE_PATH);
    if (!c?.ok) return [];
    if (text === null)
      return [
        {
          code: "GUIDE_STALE",
          message: `${GUIDE_PATH} is missing, so the agent has no guide for this campaign: run bardo check --fix or bardo guide --write.`,
          path: GUIDE_PATH,
        },
      ];
    const g = readGuideFile(text);
    const was = g.modules;
    const now = modulesOn(c.config);
    if (was === null) return [];
    const same = was.join(",") === now.join(",");
    if (same && isCurrentGuide(g, now, guideBody(c.config.name, now)))
      return [];
    const why = same
      ? "was written by an older Bardo (or for another campaign name), so it lacks what this Bardo's guide says"
      : `was written for ${was.length ? was.join(", ") : "the core only"}, but ${now.length ? now.join(", ") : "no module"} ${now.length === 1 ? "is" : "are"} on now`;
    // check --fix and guide --write leave a hand-edited guide as it is, so only --force fixes it
    const fix = g.intact
      ? same
        ? `: run bardo check --fix or bardo guide --write, which keep ${NOTES_HEADING}`
        : ": run bardo guide --write"
      : `, and it has hand edits outside ${NOTES_HEADING}, so Bardo leaves it as it is: move them under ${NOTES_HEADING} and run bardo guide --write, or run bardo guide --write --force, which keeps ${NOTES_HEADING} and saves a copy of the old file in .bardo/`;
    return [
      {
        code: "GUIDE_STALE",
        message: `${GUIDE_PATH} ${why}${fix}.`,
        path: GUIDE_PATH,
      },
    ];
  });

/**
 * check's story issues, from what can be read: session zero (sessionZeroIssues: its phase comes
 * from the log) and the quests (questIssues; none when the quests or the config cannot be read,
 * which checkCampaign reports). The party view leaves out every issue about a secret quest, so
 * its count gives none away. A story file check could not read (`refused`) is reported once, as
 * its BAD_FILE: nothing is said of what it may hold. The entities are those of the files that
 * read (`files`), an entity file that does not (refused, or one that does not parse) being there
 * unread, as checkCampaign has it: nothing is said of what names it, and the rest is checked.
 */
const storyIssues = (
  store: Store,
  files: CheckInput["files"],
  gm: boolean,
  refused: readonly string[],
) =>
  Effect.gen(function* () {
    const unread = (path: string) => isRefusedPath(refused, path);
    const text = (path: string) =>
      files.find((f) => f.path === path)?.text ?? null;
    const questsText = text(QUESTS_PATH);
    const parsed = questsText === null ? null : parseQuests(questsText);
    const quests = parsed?.ok ? parsed.quests : [];
    const gate = yield* Effect.result(store.setupWorld);
    const phase = gate._tag === "Success" ? gate.success.phase : "legacy";
    const records =
      gate._tag === "Success"
        ? setupRecordIssues(
            gate.success.logPhase,
            gate.success.mirror,
            gate.success.revision,
            lastSeq(gate.success.events),
          )
        : [];
    const zero = sessionZeroIssues(
      phase,
      text(SESSION_ZERO_PATH),
      openMainQuest(quests) !== null,
    );
    const none = {
      errors: [...records, ...zero.errors],
      warnings: zero.warnings,
    };
    if (parsed !== null && !parsed.ok) return none;
    const loaded = yield* Effect.result(
      Effect.gen(function* () {
        const config = yield* store.config;
        const st = yield* store.state;
        const { calendar } = yield* calendarOf(store);
        const { events } = yield* store.logs;
        return { config, st, calendar, events };
      }),
    );
    if (loaded._tag === "Failure") return none;
    const { config, st, calendar, events } = loaded.success;
    // as the store reads them: factions/ last, and only a faction there (SHARED_FOLDER); a file
    // there that does not read as one is skipped, no unread entity
    const entitiesIn = (inShared: boolean) =>
      tolerantEntities(
        files.filter(
          (f) =>
            kindForFolder(f.path.split("/")[0] ?? "") &&
            f.path.startsWith(`${SHARED_FOLDER}/`) === inShared,
        ),
      );
    const own = entitiesIn(false);
    const shared = entitiesIn(true);
    const map = new Map(own.entities);
    for (const [id, e] of shared.entities)
      if (e.header.kind === "faction" && !map.has(id)) map.set(id, e);
    const { unparsed } = own;
    const unreadEntities = unreadOf([...refused, ...unparsed], events.lines);
    const engine = parseEngine(st) ?? defaultEngine;
    // a player view counts only the events it sees, from the latest of them that touched the
    // quest or thread: a hidden one neither moves a stall count nor starts one
    // the party's from its sight log alone (playerView/stall.ts)
    const stalls = gm ? null : seenStalls(yield* partySightLog(store, true));
    const eventsSince =
      stalls?.eventsSince ?? seenSince(events.lines, () => true);
    const touched = stalls ?? lastTouches(events.lines, () => true);
    // the quests check could not read: their BAD_FILE is the one report of them
    const questsUnread = unread(QUESTS_PATH);
    // a quest the party may not see (a personal one of someone else, a secret one it never learned
    // of): the very rule the quest views follow, so the two cannot drift
    const party = gm ? null : yield* checkPartyLens(store);
    const unseen = (q: Quest) =>
      party === null
        ? q.kind !== "main" && q.kind !== "side"
        : !questVisible(q, party.lens, party.claims as readonly Claim[]);
    const issues = (
      questsUnread
        ? []
        : questIssues(quests, {
            // whether session zero is done is in its file too (the gate fails without it)
            setUp: phase !== "setup" && !unread(SESSION_ZERO_PATH),
            eventsSince,
            touched: touched.quest,
            engine,
            calendar,
            config,
            entities: map,
            unread: unreadEntities,
            unseen,
          })
    )
      .filter((i) => gm || !i.secret)
      .map(({ code, message, path }) => ({ code, message, path }));
    const parsedFiles = <T>(
      folder: string,
      parse: (t: string) => StoryParse<T>,
    ) =>
      files.flatMap((f) => {
        if (!f.path.startsWith(`${folder}/`)) return [];
        const p = parse(f.text);
        return p.ok ? [p.value] : [];
      });
    // nothing is said of a reference to a quest or thread check could not read (a refused
    // file's id is its file name)
    const story = threadIssues({
      threads: parsedFiles(THREADS_DIR, parseThread).map((t) =>
        questsUnread ? { ...t, quest: null } : t,
      ),
      clues: parsedFiles(CLUES_DIR, parseClue).map((c) =>
        (c.points?.kind === "thread" && unread(threadPath(c.points.id))) ||
        (c.points?.kind === "quest" && questsUnread)
          ? { ...c, points: null }
          : c,
      ),
      quests,
      entities: map,
      unread: unreadEntities,
      eventsSince,
      touched: touched.thread,
      engine,
      calendar,
    })
      .filter((i) => gm || !i.secret)
      .map(({ code, message, path }) => ({ code, message, path }));
    // the GM's alone: whether an entity has a fact is the truth's
    const beliefs: Warning[] = [];
    if (gm)
      for (const e of map.values()) {
        if (e.header.kind !== "character" && e.header.kind !== "npc") continue;
        const k = yield* Effect.result(store.knowledge(e.header.id));
        if (k._tag === "Success") {
          beliefs.push(
            ...beliefWithoutTruthWarnings(e.header.id, k.success.claims, map),
          );
          // a full file learns nothing more of what it witnesses (round 3 F-2): the GM's alone
          if (
            k.success.claims.length >= MAX_CLAIMS_PER_HOLDER ||
            Buffer.byteLength(k.success.text ?? "", "utf8") >=
              MAX_KNOWLEDGE_FILE_BYTES - 1024
          )
            beliefs.push({
              code: "KNOWLEDGE_FULL",
              message: `${e.header.id}'s knowledge file is full: what they witness is no longer written. Have them forget what no longer matters (bardo learn ${e.header.id} --forget <claim>), or trim knowledge/${e.header.id}.md by hand and run bardo check --accept.`,
              path: knowledgePath(e.header.id),
            });
        }
      }
    if (gm) {
      beliefs.push(...profileWarnings(map, events.lines));
      if (isModuleOn(config, "items")) beliefs.push(...itemWarnings(map));
      // a secret place hides even with the exploration module off, and only it discovers one
      if (!isModuleOn(config, "exploration"))
        for (const e of map.values())
          if (e.header.kind === "place" && e.header.hidden === true)
            beliefs.push({
              code: "SECRET_PLACE_OFF",
              message: `${e.header.id} is a secret place (hidden: true) while the exploration module is off: no party character can reach or discover it. Switch the module on (bardo module on exploration), or remove the line.`,
              path: e.path,
            });
      // a deep world's polities own goal clocks as factions do
      const atlasText = yield* store.readRaw(ATLAS_PATH);
      const atlas = atlasText === null ? null : parseAtlas(atlasText);
      const atlasPolities = atlas?.ok
        ? atlas.doc.polities.map((p) => p.id)
        : [];
      beliefs.push(
        ...clockWarnings(engine, {
          events: events.lines,
          // a quest or thread check could not read is as there as one it read
          quests: questsUnread
            ? (engine.clocks ?? []).flatMap((c) =>
                c.quest === undefined ? [] : [{ id: c.quest }],
              )
            : quests,
          threads: [
            ...parsedFiles(THREADS_DIR, parseThread),
            ...(engine.clocks ?? []).flatMap((c) =>
              c.thread !== undefined && unread(threadPath(c.thread))
                ? [{ id: c.thread }]
                : [],
            ),
          ],
          entities: map,
          unread: unreadEntities,
          minutesPerDay: minutesPerDay(calendar),
          polities: atlasPolities,
        }),
      );
    }
    const safety = yield* safetyIssues(store, files, events.lines, map, gm);
    return {
      errors: [...records, ...zero.errors],
      warnings: [...zero.warnings, ...safety, ...issues, ...story, ...beliefs],
    };
  });

/**
 * The limits' notices (any view: the limits are the table's), and for the GM the safety net: the
 * records, recaps, threads, clues and entity prose that hold a word of a line. It only warns.
 */
const safetyIssues = (
  store: Store,
  files: CheckInput["files"],
  events: readonly EventLine[],
  entities: ReadonlyMap<string, Entity>,
  gm: boolean,
) =>
  Effect.gen(function* () {
    const now = yield* Effect.result(limitsOfCampaign(store));
    if (now._tag === "Failure") return [];
    const out = [...limitsNotices(now.success)];
    if (!gm) return out;
    const texts: CheckedText[] = [];
    const undone = undoneSeqs(events);
    for (const e of events)
      if (
        e.command === "record" &&
        e.undoes === null &&
        !undone.has(e.seq) &&
        typeof e.data.text === "string"
      )
        texts.push({ what: `The record of event ${e.seq}`, text: e.data.text });
    for (const f of files) {
      if (f.path.startsWith(`${PLAY_SESSIONS_DIR}/`)) {
        const p = parsePlaySession(f.text);
        if (!p.ok) continue;
        for (const t of [p.value.recap, p.value.gmRecap])
          if (t !== null)
            texts.push({
              what: `Session ${p.value.no}'s recap`,
              text: t,
              path: f.path,
            });
      } else if (f.path.startsWith(`${THREADS_DIR}/`)) {
        const p = parseThread(f.text);
        if (p.ok)
          texts.push({
            what: `Thread ${p.value.id}`,
            text: [p.value.text, p.value.outcome ?? ""].join("\n"),
            path: f.path,
          });
      } else if (f.path.startsWith(`${CLUES_DIR}/`)) {
        const p = parseClue(f.text);
        if (p.ok)
          texts.push({
            what: `Clue ${p.value.id}`,
            text: p.value.text,
            path: f.path,
          });
      }
    }
    for (const e of entities.values())
      if (e.body.trim() !== "")
        texts.push({
          what: `${e.header.name} [${e.header.id}]'s prose`,
          text: e.body,
          path: e.path,
        });
    out.push(...lineWarnings(now.success.limits, texts));
    return out;
  });

const reportLines = (
  report: Pick<
    ReturnType<typeof checkCampaign>,
    "errors" | "warnings" | "counts"
  >,
) => [
  `check: ${report.errors.length} error(s), ${report.warnings.length} warning(s). ${Object.entries(
    report.counts,
  )
    .map(([k, v]) => `${k} ${v}`)
    .join(", ")}`,
  ...report.errors.map(
    (e) => `error ${e.code}: ${e.message}${e.path ? ` (${e.path})` : ""}`,
  ),
  ...report.warnings.map(
    (w) => `warning ${w.code}: ${w.message}${w.path ? ` (${w.path})` : ""}`,
  ),
];

/** A refusal as one of check's errors: its hint, which says what to do, comes along. */
const issueOf = (e: BardoError, gm: boolean) => ({
  code: e.code,
  message: gm ? `${e.message} ${e.hint ?? ""}`.trim() : WITHHELD_TEXT,
});

/**
 * A party view of a refusal names nothing: a stopped command's journal and the state's own errors
 * hold file paths and ids, so only the code is kept (USAGE says how to use the command).
 */
const partySafe = <A, R>(gm: boolean, eff: Effect.Effect<A, BardoError, R>) =>
  gm
    ? eff
    : eff.pipe(
        Effect.mapError((e) =>
          e.code === "USAGE" ? e : bardoError(e.code, WITHHELD_TEXT, null),
        ),
      );

/**
 * check's one shape: a report always, with `ok: false`, CHECK_FAILED and exit 2 when it holds an
 * error (#75).
 */
const failing = (errors: readonly unknown[]): Pick<Success, "error"> =>
  errors.length > 0 ? { error: refusalOf("CHECK_FAILED") } : {};
const refusalOf = (code: ErrorCode, hint: string | null = null) => ({
  code,
  message: ERROR_CODES[code][1],
  hint,
});

const fixLogs = (gm: boolean) =>
  Effect.gen(function* () {
    // a torn line is repaired before a stopped command is finished, whose lines would bury it
    // (commitRepairing does both, in that order, #73); with nothing to repair, finish it now
    const store = yield* openUnrecovered;
    const damage = yield* store.logDamage;
    const stopped = damage.length ? [] : yield* store.recoverKeepingEdits;
    let repaired: readonly (Omit<RepairedLog, "line"> & { line?: number })[] =
      [];
    // a state that cannot be read repairs nothing: it is one of the errors of the report, as for
    // every check, and the revision is the last event the log holds (PR #107 review)
    const st = yield* Effect.result(store.state);
    if (st._tag === "Failure") {
      const e = st.failure;
      if (e.code !== "BAD_FILE" && e.code !== "BAD_CAMPAIGN") return yield* e;
      const report = yield* campaignReport(store, gm);
      const logs = yield* Effect.result(store.logs);
      const errors = report.errors.some(
        (r) => r.message === issueOf(e, gm).message,
      )
        ? report.errors
        : [...report.errors, issueOf(e, gm)];
      return {
        command: "check",
        revision:
          logs._tag === "Success" ? lastSeq(logs.success.events.lines) : 0,
        warnings: [],
        ...erased(
          { errors, warnings: report.warnings, counts: report.counts },
          (d) => reportLines(d).join("\n"),
        ),
        ...failing(errors),
      } satisfies Success;
    }
    let revision = st.success.revision;
    if (damage.length) {
      const r = yield* store.commitRepairing((_ctx, done) =>
        plan({
          command: "repair",
          summary: `Repaired the torn last line of ${done.map((d) => d.path).join(" and ")}`,
          data: { repaired: done },
          undoable: false,
          output: null,
        }),
      );
      repaired = gm
        ? r.repaired
        : r.repaired.map(({ line: _line, ...rest }) => rest);
      revision = r.committed.seq;
    }
    // a party view names no event number, file nor what a hidden file changed (#96): a path may hold a hidden name
    const kept = gm ? [...stopped, ...(yield* store.droppedByRepair)] : [];
    const up = yield* store.upgrade;
    const upgraded = !("noop" in up);
    if (!("noop" in up)) revision = up.seq;
    const guide = yield* store.repairGuide;
    const written = guide !== null && "kept" in guide ? guide : null;
    const cleared = yield* store.clearGuards;
    const report = yield* campaignReport(store, gm);
    type Fixed = Pick<typeof report, "errors" | "warnings" | "counts"> & {
      repaired: typeof repaired;
      /** Changes of a stopped command left out of files edited by hand since. */
      kept: typeof kept;
      cleared: typeof cleared;
      upgraded: boolean;
      guideWritten: boolean;
      /** When it wrote AGENTS.md: whether there were notes under ## Your notes to carry over. */
      notesKept?: boolean;
    };
    const lines = (d: Fixed) => [
      ...(d.repaired.length
        ? d.repaired.map(
            (x) =>
              `Repaired ${x.line === undefined ? "the torn last line" : `line ${x.line}`} of ${x.path}; the damaged bytes are in ${x.archive}.`,
          )
        : d.upgraded || d.guideWritten || d.cleared.length || d.kept.length
          ? []
          : ["Nothing to repair."]),
      ...d.kept.map(
        (k) =>
          `Finished the stopped command${k.seq === undefined ? "" : ` (event ${k.seq})`} but left out its change to ${k.path === undefined ? "a campaign file" : k.path}, which was edited by hand after it stopped: the campaign's record says the command changed that file, and the file does not hold the change${k.wouldWrite === undefined ? "" : k.wouldWrite === null ? " (it would have removed the file)" : k.wouldWrite.length ? ` (it would have written: ${k.wouldWrite.join("; ")})` : ""}. Make the change again with its command, or edit the file to match, then run bardo check --accept.${k.path === undefined ? " bardo check --gm names the files edited by hand (GM information: never show it to the player)." : ""}`,
      ),
      ...(d.upgraded
        ? [
            "Upgraded the campaign to format 2: every module it had stays on (bardo module lists them).",
          ]
        : []),
      ...(d.guideWritten
        ? [
            `Wrote AGENTS.md again for the modules that are on; ${d.notesKept === true ? `your notes under ${NOTES_HEADING} are kept` : `there were no notes under ${NOTES_HEADING} to carry over`}.`,
          ]
        : []),
      ...(d.cleared.length
        ? [
            `Removed ${d.cleared.length} leftover lock guard(s) whose command is gone.`,
          ]
        : []),
      ...reportLines(d),
    ];
    const data: Fixed = {
      errors: report.errors,
      warnings: report.warnings,
      counts: report.counts,
      repaired,
      kept,
      cleared,
      upgraded,
      guideWritten: written !== null,
      ...(written === null ? {} : { notesKept: written.notesKept }),
    };
    return {
      command: "check",
      revision,
      warnings: guide !== null && !("kept" in guide) ? [guide] : [],
      ...erased(data, (d) => lines(d).join("\n")),
      ...failing(report.errors),
    } satisfies Success;
  });

export const check = Command.make(
  "check",
  {
    accept: Flag.Boolean("accept").pipe(
      Flag.withDescription("Adopt hand edits once there are no errors"),
      Flag.withDefault(false),
    ),
    fix: Flag.Boolean("fix").pipe(
      Flag.withDescription(
        "Repair a torn last line of the event or dice log (the bytes are kept in .bardo/damaged/), upgrade an old campaign, and write AGENTS.md again when it is behind the modules or an older Bardo wrote it",
      ),
      Flag.withDefault(false),
    ),
    gm: Flag.Boolean("gm").pipe(
      Flag.withDescription(
        "GM repair view: real file paths and names (never show it to the player)",
      ),
      Flag.withDefault(false),
    ),
  },
  (input) =>
    run(
      partySafe(
        input.gm,
        Effect.gen(function* () {
          const gmData = (d: unknown) =>
            input.gm ? { ...(isRecord(d) ? d : {}), view: "gm" } : d;
          const gmText = (text: string) =>
            input.gm ? gmMark("gm", text) : text;
          const gmView = (s: Success): Success =>
            s.render === undefined
              ? { ...s, data: gmData(s.data), text: gmText(s.text) }
              : {
                  ...s,
                  data: gmData(s.data),
                  render: (d) => gmText(s.render(d)),
                };
          if (input.fix && input.accept)
            return yield* bardoError(
              "USAGE",
              "Run check --fix and check --accept one at a time.",
            );
          if (input.fix) return gmView(yield* fixLogs(input.gm));
          const store = yield* input.accept ? open : openUnrecovered;
          // under the lock: a command committing while check reads would look like damage (#74)
          const { pending: rawPending, found } = yield* store.locked(
            Effect.gen(function* () {
              const pending = input.accept
                ? null
                : yield* store.journalIssue(input.gm);
              const found = yield* campaignReport(store, input.gm);
              return { pending, found };
            }),
          );
          const pending =
            rawPending === null || input.gm
              ? rawPending
              : {
                  code:
                    rawPending.code === "RECOVERY_CONFLICT"
                      ? "PENDING_RECOVERY"
                      : rawPending.code,
                  message: WITHHELD_TEXT,
                };
          // a stopped command's files are half written until the next command finishes them: what
          // check would find in them (events missing, hand edits) is that, not damage to repair (#74)
          // A damaged journal the next command cannot finish is the person's to fix, with the rest.
          const report =
            pending === null
              ? found
              : pending.code === "PENDING_RECOVERY"
                ? { ...found, errors: [pending], warnings: [] }
                : {
                    ...found,
                    // the stopped command explains the log being behind: restoring a backup would
                    // lose what it wrote (PR #87 review)
                    errors: [
                      pending,
                      ...found.errors.filter(
                        (e) => e.code !== "LOG_BEHIND_STATE",
                      ),
                    ],
                  };
          // a state that cannot be read is one of the errors, unless a stopped command rewrites it
          const st = yield* Effect.result(store.state);
          const e = st._tag === "Failure" && !pending ? st.failure : null;
          if (e && e.code !== "BAD_FILE" && e.code !== "BAD_CAMPAIGN")
            return yield* e;
          const errors =
            e &&
            !report.errors.some(
              (r) => r.message === issueOf(e, input.gm).message,
            )
              ? [...report.errors, issueOf(e, input.gm)]
              : report.errors;
          // with no state to read, the revision is the last event the log holds
          const logs = yield* Effect.result(store.logs);
          const revision =
            st._tag === "Success"
              ? st.success.revision
              : logs._tag === "Success"
                ? lastSeq(logs.success.events.lines)
                : 0;
          const data = {
            errors,
            warnings: report.warnings,
            counts: report.counts,
          };
          if (!input.accept || errors.length > 0)
            return gmView({
              command: "check",
              revision,
              warnings: [],
              ...erased(data, (d) => reportLines(d).join("\n")),
              ...(pending
                ? { error: refusalOf("PENDING_RECOVERY", pending.message) }
                : failing(errors)),
            } satisfies Success);
          // a file the store refuses makes the commit fail, and the party cannot tell whose it is:
          // with no hand edit of its own to adopt, its view goes on as if nothing was to commit
          const committed = yield* Effect.result(
            store.commit((ctx) => decideAccept(report, ctx)),
          );
          const r =
            committed._tag === "Success"
              ? committed.success
              : input.gm ||
                  report.handEdits.length > 0 ||
                  committed.failure.code !== "BAD_FILE"
                ? yield* committed.failure
                : { seq: revision };
          return gmView({
            command: "check",
            revision: r.seq,
            warnings: [],
            ...erased(
              {
                ...data,
                accepted: report.handEdits.map((h) => h.path),
              },
              (d) =>
                `${reportLines(d).join("\n")}\nAccepted ${d.accepted.length} hand-edited file(s).`,
            ),
          } satisfies Success);
        }),
      ),
      { tolerant: true, gm: input.gm },
    ),
).pipe(
  Command.withDescription(
    "Check the campaign; --accept adopts hand edits; --gm shows real paths for repairs",
  ),
);
