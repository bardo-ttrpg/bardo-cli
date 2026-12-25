import { isManagedPath, validateWrite } from "../campaign/fileKinds.ts";
import { AGENT_FILE_STEMS_TEXT, isAgentFileName } from "../campaign/path.ts";
import { ENTITY_FOLDERS, parseEntityFile } from "../entity/entityFile.ts";
import { type Refusal, refuse } from "../errors.ts";
import { isRecord } from "../guards.ts";
import { isSha256, type Sha256, sha256Hex } from "../hash.ts";
import type { Claim } from "../knowledge/knowledge.ts";
import { knowledgePartOf } from "../knowledge/knowledge.ts";
import type { EventLine } from "../log/events.ts";
import { isSeq, undoTarget } from "../log/events.ts";
import { engineOf, type FileWrite, type Plan, plan } from "../plan.ts";
import { eventContext, shownEvent } from "../sight/history.ts";
import { engineHash, parseEngine } from "../state.ts";
import { GM_TABLE } from "../tables/table.ts";
import type { Lens, Shown } from "../views/lens.ts";
import type { CommitContext, Entity } from "../world.ts";

export interface UndoOutput {
  readonly undid: number;
  readonly command: string;
  readonly summary: string;
  readonly files: readonly string[];
  /** What each file held before the undone event: what undo writes back. */
  readonly before?: Readonly<Record<string, string | null>>;
  readonly voided: readonly string[];
  readonly seq: number;
}

/** The view an undo is named through, or null when it cannot be built (nothing is named). */
export interface UndoViewing {
  readonly lens: Lens;
  readonly entities: ReadonlyMap<string, Entity>;
  /** The viewers' knowledge claims, for what they believed of a changed fact (none when absent). */
  readonly claims?: readonly Claim[];
}

/**
 * A file undo restored, as the view may see it: an entity file by the entity's display name,
 * a knowledge file by its holder's, with the path only when it gives nothing away; any other
 * file (bardo.json, a session log) by its path. Without a view nothing is named. `prior` is
 * the file before the undo, to name an entity the undo removes.
 */
export function restoredFile(
  path: string,
  view: UndoViewing | null,
  prior: string | null,
): { name: string; id?: string; path?: string } {
  if (view === null) return { name: "a file" };
  const { lens, entities } = view;
  if (path.startsWith("knowledge/")) {
    const s = lens.display(knowledgePartOf(path).holder);
    const name = `knowledge of ${s.name}`;
    return s.id === undefined ? { name } : { name, id: s.id, path };
  }
  const folder = path.split("/")[0] ?? "";
  if (!ENTITY_FOLDERS.includes(folder)) return { name: path, path };
  const now = [...entities.values()].find((e) => e.path === path)?.header;
  let header = now;
  if (!header && prior !== null)
    try {
      header = parseEntityFile(prior).header ?? undefined;
    } catch {
      header = undefined;
    }
  if (!header) return { name: "an entity file" };
  const s: Shown = lens.display(header.id, header);
  return s.id === undefined ? { name: s.name } : { ...s, path };
}

/**
 * What undo shows, to the GM: the undone event's summary as the GM's view shows that event
 * (hidden when it does not show it at all), and the restored files named through restoredFile.
 * Without a view nothing is named.
 */
export function undoView(
  o: UndoOutput,
  view: UndoViewing | null,
  events: readonly EventLine[],
  prior: ReadonlyMap<string, string | null>,
) {
  const target = events.find((e) => e.seq === o.undid);
  const line =
    view === null || target === undefined
      ? null
      : shownEvent(view.lens, target, eventContext(events, []));
  const shown = line?.summary ?? null;
  const gmOnly = view === null;
  const { before: _before, ...rest } = o;
  return {
    ...rest,
    undid: o.undid,
    command: gmOnly ? null : (line?.command ?? o.command),
    files: gmOnly
      ? []
      : o.files.map((path) =>
          restoredFile(path, view, prior.get(path) ?? null),
        ),
    voided: gmOnly ? [] : o.voided,
    summary: shown,
    hidden: shown === null,
  };
}
export type UndoView = ReturnType<typeof undoView>;

/** .bardo/undo/<seq>.json: what each file held before event <seq>. */
export interface UndoBlob {
  readonly v: 1;
  readonly seq: number;
  readonly files: readonly {
    readonly path: string;
    readonly before: string | null;
    readonly after: Sha256 | null;
  }[];
  readonly state?: {
    readonly before: Readonly<Record<string, unknown>>;
    readonly after: Sha256;
  };
}

export const UNDO_KEEP = 200;
export const undoBlobPath = (seq: number) => `.bardo/undo/${seq}.json`;

/**
 * A path a command, a journal replay or an undo may write: exactly a file name Bardo itself
 * writes. bardo.json; an entity, knowledge or rule file named by a valid id; a session log named
 * by its date; the fixed world and story files. Never .bardo/, the guides `init` writes once, or any other
 * name, in a tracked folder or not, that an agent or editor loads (`sessions/CLAUDE.md`,
 * `.claude/settings.json`, `.mcp.json`), nor a file an agent loads as instructions in any case and
 * any folder (`npcs/Agents.md`), which a case-insensitive file system aliases to one.
 */
export const isWritablePath = (path: string): boolean =>
  isManagedPath(path) && !isAgentFilePath(path);

/** The last segment of the path names a file an agent loads as instructions. */
export const isAgentFilePath = (path: string): boolean =>
  isAgentFileName(path.slice(path.lastIndexOf("/") + 1));

/** The refusal for a write to such a file: Bardo reads it, never writes it. */
export const refuseAgentFile = (path: string): Refusal =>
  refuse(
    "AGENT_FILE_NAME",
    `${path} is named like a file a coding agent loads as instructions (${AGENT_FILE_STEMS_TEXT}), so Bardo reads it but will not write it.`,
    "Rename the file and its id by hand (for example to claude-2, and fix every at: and exit that names it), then run bardo check.",
  );

/**
 * Where .bardo/state.json changed outside Bardo, as far as the log can tell: an event logs the
 * hashes of the state it started from and left (#73), and for an event logged before that, its
 * undo image, while kept and matching the log, records them (an undo leaves the state the event
 * it took back started from). Before event `before`, whose start was not the state the log had
 * left, or after the last event (`before` null), when the file is not the state that left.
 * Null: no such change, or none the log can show. Undo refuses on the same test, and a hand edit
 * that a later command carried on is found here too. The caller passes
 * the events to look over: check, its latest few.
 */
export function stateEditedAt(
  events: readonly EventLine[],
  blob: (seq: number) => UndoBlob | null,
  engine: Parameters<typeof engineHash>[0],
): { readonly before: number | null } | null {
  const hashOf = (fields: Readonly<Record<string, unknown>>) => {
    const e = parseEngine(fields);
    return e === null ? null : engineHash(e);
  };
  // an image changed by hand says nothing of the state (PR #103 review): it is UNDO_EDITED,
  // not an edit of state.json
  const bySeq = new Map(events.map((e) => [e.seq, e]));
  const trusted = (seq: number) => {
    const b = blob(seq);
    const e = bySeq.get(seq);
    return b !== null && e !== undefined && imageMatches(e, b) ? b : null;
  };
  let known: string | null = null;
  // the first edit found, unless a later check --accept adopted it
  let found: number | null = null;
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    // the log's own hashes, where the event has them (#73); check --accept adopts the state as
    // it stands, and any edit before it
    if (e.state) {
      if (e.command === "accept") found = null;
      else if (known !== null && e.state.before !== known) found ??= e.seq;
      known = e.state.after;
      continue;
    }
    if (e.undoes !== null) {
      const target = trusted(e.undoes);
      if (target === null) known = null;
      else if (target.state) known = hashOf(target.state.before);
      continue;
    }
    // an event undo cannot take back (accept, repair, the guide's write) changes no state
    if (!e.undoable) continue;
    const own = trusted(e.seq);
    if (own === null) {
      known = null;
      continue;
    }
    if (!own.state) continue;
    if (known !== null && hashOf(own.state.before) !== known) found ??= e.seq;
    known = own.state.after;
  }
  if (found !== null) return { before: found };
  return known !== null && known !== engineHash(engine)
    ? { before: null }
    : null;
}

/**
 * Whether an undo image holds what the log says its event changed: a hand-edited or forged image
 * would be written back as Bardo's own and undo would no longer be exact (#73). Every file in it
 * matches its log entry, and every file the log says changed is in it (the log also lists files
 * the event only read, and the image files an event wrote back unchanged). Its state is the one
 * the log's hashes name, and is there if the event changed the state; an event logged before
 * Bardo logged those hashes vouches for no state.
 */
export function imageMatches(event: EventLine, blob: UndoBlob): boolean {
  if (blob.seq !== event.seq) return false;
  const logged = new Map(event.files.map((f) => [f.path, f]));
  const imaged = new Set(blob.files.map((f) => f.path));
  if (event.files.some((f) => f.before !== f.after && !imaged.has(f.path)))
    return false;
  const filesMatch = blob.files.every((f) => {
    const l = logged.get(f.path);
    return (
      l !== undefined &&
      l.after === f.after &&
      l.before === (f.before === null ? null : sha256Hex(f.before))
    );
  });
  const st = event.state;
  if (!filesMatch || st === undefined) return filesMatch;
  if (!blob.state) return st.before === st.after;
  // hashed as stored: the commit logged engineHash of the very fields it stored (engineFields),
  // and JSON keeps their text, so no reading of them can move the hash
  return (
    sha256Hex(JSON.stringify(blob.state.before)) === st.before &&
    blob.state.after === st.after
  );
}

/** Parses an undo image, refusing (null) any path a command may not write. */
export function parseUndoBlob(text: string): UndoBlob | null {
  try {
    return checkUndoBlob(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The image's own fields are checked and the rest is passed through as found: keys this version does not know (a later one may add them) and the key order are kept, because recovery writes the image back. */
function checkUndoFile(f: unknown): UndoBlob["files"][number] | null {
  if (
    !isRecord(f) ||
    typeof f.path !== "string" ||
    !isManagedPath(f.path) ||
    !(f.before === null || typeof f.before === "string") ||
    validateWrite(f.path, f.before) !== null
  )
    return null;
  if (f.after !== null && !isSha256(f.after)) return null;
  return { ...f, path: f.path, before: f.before, after: f.after };
}

export function checkUndoBlob(o: unknown): UndoBlob | null {
  if (
    !isRecord(o) ||
    o.v !== 1 ||
    !isSeq(o.seq) ||
    o.seq < 1 ||
    !Array.isArray(o.files)
  )
    return null;
  const seen = new Set<string>();
  const files: UndoBlob["files"][number][] = [];
  for (const raw of o.files) {
    const f = checkUndoFile(raw);
    if (f === null || seen.has(f.path)) return null;
    seen.add(f.path);
    files.push(f);
  }
  if (o.state === undefined) return { ...o, v: 1, seq: o.seq, files };
  const st = o.state;
  if (
    !isRecord(st) ||
    !isRecord(st.before) ||
    parseEngine(st.before) === null ||
    !isSha256(st.after)
  )
    return null;
  return {
    ...o,
    v: 1,
    seq: o.seq,
    files,
    state: { ...st, before: st.before, after: st.after },
  };
}

export function decideUndo(
  world: {
    readonly events: readonly EventLine[];
    readonly blob: (seq: number) => UndoBlob | null;
    readonly currentHash: (path: string) => string | null;
    /** The GM-only tables' paths, which the refusal never names: undo answers in the party view. */
    readonly gmTablePaths?: ReadonlySet<string>;
    /** Whether the party's view shows an event (rerollView): the refusal names nothing of one it does not. */
    readonly shows: (e: EventLine) => boolean;
  },
  ctx: CommitContext,
): Plan<UndoOutput> | Refusal {
  const target = undoTarget(world.events);
  if (!target) return refuse("NOTHING_TO_UNDO");
  const blob = world.blob(target.seq);
  if (!blob || blob.seq !== target.seq)
    return refuse(
      "NOTHING_TO_UNDO",
      `The undo image of the latest event is missing or damaged.`,
      `Bardo keeps the last ${UNDO_KEEP} events.`,
    );
  if (!imageMatches(target, blob))
    return refuse(
      "BAD_UNDO",
      `The undo image of the latest event does not match what the log recorded: it was changed by hand.`,
      "Bardo will not restore it. Run bardo check, which names the image (UNDO_EDITED): put it back from a copy or version control, then undo again.",
    );
  const agentFile = blob.files.find((f) => isAgentFilePath(f.path));
  if (agentFile) return refuseAgentFile(agentFile.path);
  const changed = blob.files
    .filter((f) => world.currentHash(f.path) !== f.after)
    .map((f) => f.path);
  const engine = engineOf(ctx);
  const restore = blob.state ? parseEngine(blob.state.before) : null;
  if (blob.state && engineHash(engine) !== blob.state.after)
    changed.push(".bardo/state.json");
  if (changed.length)
    return !world.shows(target)
      ? refuse(
          "UNDO_CONFLICT",
          `A file that the latest event wrote has changed since.`,
          "Run bardo check --gm, which names it. Undo takes the event back only from the file as the event left it: put that back by hand, then undo again; accepting the edit does not let undo through.",
        )
      : refuse(
          "UNDO_CONFLICT",
          `Changed since the latest event: ${[
            ...new Set(
              changed.map((p) => (world.gmTablePaths?.has(p) ? GM_TABLE : p)),
            ),
          ].join(", ")}.`,
          "Run bardo check, which names the files. Undo takes the event back only from the files as the event left them: put the change back by hand, then undo again. Accepting the edit with bardo check --accept does not let undo through.",
        );
  return plan({
    command: "undo",
    summary: `Undid event ${target.seq}: ${target.summary}`,
    data: { undid: target.seq, command: target.command },
    changes: blob.files.map(
      (f): FileWrite =>
        f.before === null
          ? { path: f.path, remove: true }
          : { path: f.path, content: f.before },
    ),
    voids: target.rolls,
    undoes: target.seq,
    undoable: false,
    ...(restore ? { state: restore } : {}),
    output: {
      undid: target.seq,
      command: target.command,
      summary: target.summary,
      files: blob.files.map((f) => f.path),
      before: Object.fromEntries(blob.files.map((f) => [f.path, f.before])),
      voided: target.rolls,
      seq: ctx.seq,
    },
  });
}
