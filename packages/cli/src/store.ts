import { Effect, FileSystem, Path } from "effect";
import { bardoError } from "./errors.ts";
import { lockOf } from "./lock.ts";
import { fileFailure, isTag, type StoreOptions } from "./storeBase.ts";
import { commitOf } from "./storeCommit.ts";
import { filesOf } from "./storeFiles.ts";
import { readerOf } from "./storeRead.ts";
import { repairOf } from "./storeRepair.ts";

export { startOf } from "./lock.ts";
export { fileFailure, type StoreOptions } from "./storeBase.ts";
export {
  type Committed,
  logOverflows,
  SECRET_STATE_KEY,
  secretInvalid,
  type Unchanged,
  type Witnessed,
} from "./storeCommit.ts";
export { keeper, type PastTest } from "./storeRead.ts";
export type { RepairedLog } from "./storeRepair.ts";

/** Why a folder `--campaign` or `BARDO_CAMPAIGN` names holds no campaign: fixed text, no path. */
const namedFolderFault = (
  source: string,
  kind: "missing" | "empty" | "file",
) =>
  kind === "missing"
    ? `The folder ${source} names does not exist.`
    : kind === "empty"
      ? `The folder ${source} names holds no bardo.json.`
      : `The folder ${source} names is a file, not a campaign folder.`;
const namedFolderHint = (source: string) =>
  `Check the folder ${source} names: bardo init makes a campaign in a new or empty folder (--here for one that holds other files).`;
/**
 * The NO_CAMPAIGN texts the error boundary may show as they are: they hold no path, which could
 * hold a hidden name before any lens exists (#75).
 */
export const NAMED_FOLDER_TEXTS: ReadonlySet<string> = new Set(
  ["--campaign", "BARDO_CAMPAIGN"].flatMap((s) => [
    ...(["missing", "empty", "file"] as const).map((k) =>
      namedFolderFault(s, k),
    ),
    namedFolderHint(s),
  ]),
);

/**
 * The campaign a command runs in: the folder `--campaign` names; else the nearest folder holding
 * bardo.json, from `cwd` up; else the one `BARDO_CAMPAIGN` names. The folder you stand in beats a
 * stale BARDO_CAMPAIGN, as the help and README say (#75).
 */
export const locateCampaign = (
  flag: string | null,
  env: string | null,
  cwd: string,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const holds = (dir: string) =>
      fs
        .exists(path.join(dir, "bardo.json"))
        .pipe(Effect.orElseSucceed(() => false));
    const named = (given: string, source: string) =>
      Effect.gen(function* () {
        const dir = path.resolve(cwd, given);
        if (yield* holds(dir)) return dir;
        const kind = yield* fs.stat(dir).pipe(
          Effect.map((s) => s.type),
          Effect.orElseSucceed(() => null),
        );
        return yield* bardoError(
          "NO_CAMPAIGN",
          namedFolderFault(
            source,
            kind === null ? "missing" : kind === "Directory" ? "empty" : "file",
          ),
          namedFolderHint(source),
        );
      });
    if (flag !== null) return yield* named(flag, "--campaign");
    let dir = path.resolve(cwd);
    for (;;) {
      if (yield* holds(dir)) return dir;
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
    if (env !== null) return yield* named(env, "BARDO_CAMPAIGN");
    return yield* bardoError("NO_CAMPAIGN");
  });

export type Store = Effect.Success<ReturnType<typeof openStore>>;

export const openStore = (root: string, options: StoreOptions = {}) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const reader = readerOf(root, options, fs, path);
    const files = filesOf(reader, fs, path);
    const {
      abs,
      now,
      fault,
      campaignRoot,
      readRaw,
      holding,
      refusedCopies,
      readsPastCopies,
      entities,
    } = reader;
    const { remove, mustContain, retryBusy } = files;
    const { acquire, own, release, takeover } = lockOf({
      fs,
      abs,
      now,
      fault,
      campaignRoot,
      readRaw,
      remove,
      mustContain,
      retryBusy,
      isTag,
      fileFailure,
      options,
    });
    const withLock = <A, E, R>(
      body: (token: string) => Effect.Effect<A, E, R>,
    ) =>
      Effect.acquireUseRelease(
        acquire.pipe(
          Effect.tap(() => Effect.sync(() => holding(true))),
          Effect.tap(() => fault("lock").pipe(Effect.orDie)),
        ),
        // a command that writes refuses a GM-only copy of an id, which only a party view reads
        // past: under the lock the entities are read strictly
        (token) =>
          readsPastCopies()
            ? Effect.flatMap(
                entities.pipe(Effect.tapError(refusedCopies)),
                () => body(token),
              )
            : body(token),
        (token) =>
          release(token).pipe(
            Effect.ensuring(Effect.sync(() => holding(false))),
          ),
      );

    const repair = repairOf({ reader, files, fs, own, takeover, withLock });
    const commits = commitOf({ reader, files, repair, options, own, withLock });

    return {
      root,
      locked: commits.locked,
      read: reader.read,
      readRaw,
      listMarkdown: reader.listMarkdown,
      config: reader.config,
      entities,
      entity: reader.entity,
      pastUnreadableBy: reader.pastUnreadableBy,
      knowledge: reader.knowledge,
      logs: reader.logs,
      logCap: reader.logCap,
      /** The logs for a view's lens, which a commit does not wait on: what it hides, not what a command decides from. */
      peekLogs: reader.unwatched(reader.logs),
      state: reader.state,
      setupWorld: reader.setupWorld,
      undoBlob: reader.undoBlob,
      recover: commits.recover,
      recoverKeepingEdits: commits.recoverKeepingEdits,
      droppedByRepair: commits.droppedByRepair,
      repairGuide: commits.repairGuide,
      journalIssue: commits.journalIssue,
      ownFileProblems: files.ownFileProblems,
      unwritableFolders: files.unwritableFolders,
      logDamage: repair.logDamage,
      repairLogs: repair.repairLogs,
      clearGuards: repair.clearGuards,
      commit: commits.commit,
      commitRepairing: commits.commitRepairing,
      commitProbed: commits.commitProbed,
      commitWitnessed: commits.commitWitnessed,
      upgrade: commits.upgrade,
      writeAtomic: files.writeAtomic,
    };
  });
