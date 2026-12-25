// Finishing a command a crash stopped part-way: the store's pending journal is checked against
// the files, then rolled forward.

import {
  type EngineState,
  eventSpecOf,
  hasLine,
  type LogRead,
  lastSeq,
  parseEventLine,
  parseShard,
  shardNumber,
  stateText,
  undoBlobPath,
  type Warning,
} from "@bardo/core";
import { Effect } from "effect";
import { type BardoError, bardoError } from "./errors.ts";
import type { Containment } from "./files.ts";
import type { GuideWritten } from "./guideSync.ts";
import { sha256Hex } from "./hash.ts";
import { type Journal, parseJournal, type State } from "./journal.ts";

/** A change of a stopped command that was not written because its file was edited by hand since. */
export interface Dropped {
  readonly seq: number;
  readonly path: string;
  /** The header lines the command would have written that the file lacks; null: it would remove the file. */
  readonly wouldWrite: readonly string[] | null;
}

const MAX_SHOWN_LINES = 6;

/** The front matter lines of `content` that `current` does not have, as the change the command made. */
const headerLinesMissing = (content: string, current: string | null) => {
  const have = new Set((current ?? "").split("\n").map((l) => l.trim()));
  const lines = content.split("\n");
  const end = lines.indexOf("---", 1);
  return lines
    .slice(lines[0] === "---" ? 1 : 0, end === -1 ? lines.length : end)
    .map((l) => l.trim())
    .filter((l) => l !== "" && !have.has(l))
    .slice(0, MAX_SHOWN_LINES)
    .map((l) => (l.length > 80 ? `${l.slice(0, 77)}...` : l));
};

export const recoveryOf = (deps: {
  readonly onDisk: (rel: string) => Effect.Effect<string | null, BardoError>;
  readonly abs: (rel: string) => string;
  readonly own: (token: string) => Effect.Effect<void, BardoError>;
  readonly writeAtomic: (
    rel: string,
    content: string | Uint8Array,
  ) => Effect.Effect<void, BardoError>;
  readonly remove: (rel: string) => Effect.Effect<void, BardoError>;
  readonly step: (name: string) => Effect.Effect<void, never>;
  readonly state: Effect.Effect<State, BardoError>;
  readonly appendNew: (
    rel: string,
    wanted: readonly string[],
  ) => Effect.Effect<void, BardoError>;
  readonly readRaw: (rel: string) => Effect.Effect<string | null, BardoError>;
  readonly contained: (rel: string) => Effect.Effect<Containment, BardoError>;
  readonly nonFile: (rel: string) => Effect.Effect<boolean, BardoError>;
  readonly syncGuide: (opts: {
    readonly always: boolean;
    readonly force: boolean;
    readonly seq: number;
    readonly token: string;
  }) => Effect.Effect<Warning | GuideWritten | null>;
  readonly withLock: <A, E, R>(
    body: (token: string) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | BardoError, R>;
  readonly ownFilesSound: Effect.Effect<void, BardoError>;
  readonly logsSound: (j: Journal | null) => Effect.Effect<void, BardoError>;
  readonly parsedLog: <T>(
    file: string,
    text: string,
    parse: (line: string) => T | null,
  ) => LogRead<T>;
  readonly engineOf: (s: State) => EngineState;
  readonly INDEX_MADE: string;
  readonly JOURNAL: string;
  readonly STATE: string;
  readonly EVENTS: string;
  readonly DICE: string;
}) => {
  const {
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
  } = deps;

  /**
   * The files the journal writes that changed since the command stopped (RECOVERY_CONFLICT).
   * `keepEdits`: those edits are the person's to keep, so the files are returned, to be left as
   * they are; a log that no longer holds the journal's event stays a conflict.
   */
  const preflight = (j: Journal, keepEdits: boolean, showPaths = false) =>
    Effect.gen(function* () {
      const conflicts: string[] = [];
      for (const w of j.writes) {
        const now = yield* onDisk(w.path);
        const cur = now === null ? null : sha256Hex(now);
        const after = w.content === null ? null : sha256Hex(w.content);
        if (cur !== after && cur !== w.before) conflicts.push(w.path);
      }
      const raw = (yield* onDisk(EVENTS)) ?? "";
      const log = parsedLog(abs(EVENTS), raw, parseEventLine);
      const tail = lastSeq(log.lines);
      const logTaken = tail >= j.seq && !hasLine(raw, j.event);
      if (logTaken) conflicts.push(EVENTS);
      if (conflicts.length && !(keepEdits && !logTaken))
        return yield* bardoError(
          "RECOVERY_CONFLICT",
          `The unfinished command ${j.seq} would overwrite changes made since it stopped in ${showPaths ? conflicts.join(", ") : logTaken ? EVENTS : `${conflicts.length} file${conflicts.length === 1 ? "" : "s"}`}.`,
          logTaken
            ? "Another command took its number. Remove .bardo/pending.json by hand and run bardo check. To find the files, run bardo check --gm to see real file paths (GM information: never show it to the player)."
            : "Run bardo check --fix: it finishes the stopped command and keeps your edits of those files, so they will not hold what the command changed in them; it lists each such file and how to put the change right, and bardo check --accept then adopts the files. To keep the command's version of a file instead, put back the text the file had before your edit, then run any command. Do not remove .bardo/pending.json by hand: the stopped command's event is in it. To find the files, run bardo check --gm to see real file paths (GM information: never show it to the player).",
        );
      return conflicts;
    });

  const rollForward = (j: Journal, token: string, keepEdits = false) =>
    Effect.gen(function* () {
      const kept = yield* preflight(j, keepEdits);
      yield* own(token);
      if (j.undo)
        yield* writeAtomic(undoBlobPath(j.seq), `${JSON.stringify(j.undo)}\n`);
      if (j.prune) yield* remove(j.prune);
      yield* step("undo");
      const dropped: Dropped[] = [];
      for (const w of j.writes) {
        const now = yield* onDisk(w.path);
        if (kept.includes(w.path)) {
          // an edit made on top of what the command wrote leaves its change in the file
          if (w.content && now?.includes(w.content)) continue;
          dropped.push({
            seq: j.seq,
            path: w.path,
            wouldWrite:
              w.content === null ? null : headerLinesMissing(w.content, now),
          });
          continue;
        }
        const after = w.content === null ? null : sha256Hex(w.content);
        if ((now === null ? null : sha256Hex(now)) === after) continue;
        yield* own(token);
        if (w.content === null) yield* remove(w.path);
        else yield* writeAtomic(w.path, w.content);
      }
      yield* step("files");
      for (const w of j.index ?? []) {
        yield* own(token);
        const n = shardNumber(w.path);
        const readable =
          w.content !== null &&
          n !== null &&
          parseShard(w.content, n, sha256Hex, INDEX_MADE) !== null;
        if (readable && w.content !== null)
          yield* writeAtomic(w.path, w.content);
        else yield* remove(w.path);
      }
      yield* step("index");
      yield* own(token);
      const st = yield* state;
      yield* writeAtomic(
        STATE,
        stateText(
          Math.max(j.state.revision, st.revision),
          engineOf(j.state),
          j.state,
        ),
      );
      yield* step("state");
      yield* own(token);
      yield* appendNew(EVENTS, [j.event]);
      yield* step("events");
      yield* own(token);
      yield* appendNew(DICE, j.dice);
      yield* step("dice");
      yield* own(token);
      yield* remove(JOURNAL);
      yield* step("clear");
      return dropped;
    });

  const pendingJournal = Effect.gen(function* () {
    const text = yield* readRaw(JOURNAL);
    if (text === null) return null;
    const bad = (why: string) =>
      bardoError(
        "BAD_JOURNAL",
        `.bardo/pending.json cannot be replayed: ${why}. Nothing was changed.`,
        "bardo check still reports on the campaign. Check the files the journal names, then remove .bardo/pending.json by hand.",
      );
    const j = parseJournal(text);
    if (!j)
      return yield* bad(
        "it is damaged, or writes a file Bardo does not manage or could not read back",
      );
    for (const rel of [
      ...j.writes.map((w) => w.path),
      ...(j.prune ? [j.prune] : []),
      undoBlobPath(j.seq),
    ]) {
      const c = yield* contained(rel);
      if (c.kind === "blocked")
        return yield* bad(`${c.at} is a file, not a folder`);
      if (c.kind === "outside")
        return yield* bad(`${rel} leads outside the campaign`);
    }
    for (const rel of [
      ...j.writes.map((w) => w.path),
      ...(j.prune ? [j.prune] : []),
      ...(j.undo ? [undoBlobPath(j.seq)] : []),
    ])
      if (yield* nonFile(rel))
        return yield* bad(`${rel} is not a regular file`);
    return j;
  });

  /** `gm`: the files are named; a party view says how many, as a path may hold a hidden name. */
  const journalIssue = (gm: boolean) =>
    Effect.gen(function* () {
      if ((yield* readRaw(JOURNAL)) === null) return null;
      const issue = (code: string, message: string) => ({
        code,
        message,
        path: JOURNAL,
      });
      const j = yield* Effect.result(pendingJournal);
      if (j._tag === "Failure")
        return issue(
          j.failure.code,
          `${j.failure.message} ${j.failure.hint ?? ""}`.trim(),
        );
      if (j.success === null) return null;
      const pf = yield* Effect.result(preflight(j.success, false, gm));
      if (pf._tag === "Failure")
        return issue(
          pf.failure.code,
          `${pf.failure.message} ${pf.failure.hint ?? ""}`.trim(),
        );
      // the files it writes, by path, so a view that hides a name in one says how to see it
      return {
        ...issue(
          "PENDING_RECOVERY",
          `Command ${j.success.seq} stopped before it finished (it writes ${gm ? j.success.writes.map((w) => w.path).join(", ") || "no files" : `${j.success.writes.length} file${j.success.writes.length === 1 ? "" : "s"}`}). The next bardo command completes it, a read such as bardo history too; only bardo check without --accept or --fix leaves it.`,
        ),
        ...(gm
          ? { writes: j.success.writes.map((w) => ({ path: w.path })) }
          : {}),
      };
    });

  /**
   * A journal a stopped command left, rolled forward; the command stopped before it wrote
   * AGENTS.md again, so guide --write, and a journal that writes bardo.json, sync the guide too.
   */
  const recoverJournal = (j: Journal, token: string, keepEdits = false) =>
    Effect.gen(function* () {
      const dropped = yield* rollForward(j, token, keepEdits);
      const event = parseEventLine(j.event);
      const asked = event !== null && eventSpecOf(event)?.guide === "write";
      if (asked || j.writes.some((w) => w.path === "bardo.json"))
        yield* syncGuide({
          always: asked,
          force: asked && event?.data.forced === true,
          seq: j.seq,
          token,
        });
      return dropped;
    });

  const recoverWith = (keepEdits: boolean) =>
    Effect.gen(function* () {
      if ((yield* readRaw(JOURNAL)) === null) return null;
      return yield* withLock((token) =>
        Effect.gen(function* () {
          const j = yield* pendingJournal;
          if (!j) return null;
          yield* ownFilesSound;
          yield* logsSound(j);
          return yield* recoverJournal(j, token, keepEdits);
        }),
      );
    });
  const recover = Effect.map(recoverWith(false), (r) => r !== null);
  /** check --fix: finishes the stopped command and leaves the files edited since as they are, and says which. */
  const recoverKeepingEdits = Effect.map(recoverWith(true), (r) => r ?? []);

  return {
    rollForward,
    pendingJournal,
    journalIssue,
    recoverJournal,
    recover,
    recoverKeepingEdits,
  };
};
