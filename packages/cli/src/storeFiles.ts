import {
  accessSync,
  constants as fsConstants,
  readFileSync,
  statSync,
  truncateSync,
} from "node:fs";
import { hasLine, TRACKED_FOLDERS } from "@bardo/core";
import { Effect, type FileSystem, type Path } from "effect";
import { type BardoError, bardoError, errnoOf } from "./errors.ts";
import {
  type AppendRefusal,
  appendTo,
  type Containment,
  containmentOf,
  isLink,
  isNonFile,
  linkCount,
  realPathOf,
  release as releaseStaged,
  removeTemp,
  stage,
} from "./files.ts";
import {
  cutFrom,
  DICE,
  EVENTS,
  fileFailure,
  isTag,
  JOURNAL,
  nonFileHint,
  STATE,
  tornTail,
  UNWRITABLE,
} from "./storeBase.ts";
import type { Reader } from "./storeRead.ts";

export type Files = ReturnType<typeof filesOf>;

/** The campaign's files on disk: containment, what may be written, and the writes. */
export const filesOf = (
  reader: Reader,
  fs: FileSystem.FileSystem,
  path: Path.Path,
) => {
  const { root, abs, texts, forget, onDisk, campaignRoot } = reader;
  /**
   * Where a path leads: "inside" the campaign, "outside" it through a link, or "blocked" by a
   * file (named by `at`) standing where one of its folders should be.
   */
  let realRoot: string | null = null;
  const contained = (rel: string) =>
    Effect.try({
      try: (): Containment => {
        if (realRoot === null) {
          const r = realPathOf(root);
          if (r === "missing" || r === "unresolved")
            throw new Error("The campaign folder cannot be resolved.");
          realRoot = r;
        }
        return containmentOf(root, realRoot, rel);
      },
      catch: (e) => fileFailure(rel, "read", e),
    });
  const mustContain = (rel: string) =>
    Effect.gen(function* () {
      const c = yield* contained(rel);
      if (c.kind === "blocked")
        return yield* bardoError(
          "BAD_FILE",
          `${c.at} is a file, not a folder, so ${rel} cannot be written.`,
          "Move the file away, then run bardo check.",
          rel,
        );
      if (c.kind === "outside")
        return yield* bardoError(
          "BAD_FILE",
          `${rel} leads outside the campaign through a symbolic link.`,
          "Replace the link with a real file or folder.",
          rel,
        );
    });

  const nonFile = (rel: string) =>
    Effect.try({
      try: () => isNonFile(abs(rel)),
      catch: (e) => fileFailure(rel, "read", e),
    });
  /** Refuses before anything is written when a folder (or a pipe) sits where a file goes. */
  const mustBeFileOrAbsent = (rel: string) =>
    Effect.gen(function* () {
      if (yield* nonFile(rel))
        return yield* bardoError(
          "BAD_FILE",
          `${rel} is not a regular file.`,
          nonFileHint(rel),
          rel,
        );
    });

  /**
   * Bardo's own files a commit writes whatever it changes: each must be a regular file of its
   * own, not a symbolic link (even one inside the campaign), and a log, appended in place, must
   * have no other name. Checked under the lock before anything is written, so a refusal
   * changes nothing.
   */
  const ownFileSound = (rel: string) =>
    Effect.gen(function* () {
      yield* mustContain(rel);
      if (
        yield* Effect.try({
          try: () => isLink(abs(rel)),
          catch: (e) => fileFailure(rel, "read", e),
        })
      )
        return yield* bardoError(
          "BAD_FILE",
          `${rel} is a symbolic link; Bardo keeps its own files as real files.`,
          "Replace the link with the file it points to, then run bardo check.",
        );
      yield* mustBeFileOrAbsent(rel);
      if (
        (rel === EVENTS || rel === DICE) &&
        (yield* Effect.try({
          try: () => linkCount(abs(rel)),
          catch: (e) => fileFailure(rel, "read", e),
        })) > 1
      )
        return yield* logRefusal(rel, "linked");
    });
  const OWN_FILES = [JOURNAL, STATE, EVENTS, DICE] as const;
  const ownFilesSound = Effect.forEach(OWN_FILES, ownFileSound, {
    discard: true,
  });
  /** What `ownFilesSound` would refuse, every problem, for `check` to report. */
  const ownFileProblems = Effect.gen(function* () {
    const out: BardoError[] = [];
    for (const rel of OWN_FILES) {
      const r = yield* Effect.result(ownFileSound(rel));
      if (r._tag === "Failure" && r.failure.code === "BAD_FILE")
        out.push(r.failure);
    }
    return out;
  });

  /**
   * The tracked folders Bardo may not write into (no write or search permission, a read-only
   * file system), for check: every command that writes there would fail. Windows keeps no such
   * permission on a folder.
   */
  const unwritableFolders = Effect.sync(() =>
    process.platform === "win32"
      ? []
      : TRACKED_FOLDERS.flatMap((folder) => {
          try {
            // a file in a folder's place is reported as one where the folder is listed
            if (!statSync(abs(folder)).isDirectory()) return [];
            accessSync(abs(folder), fsConstants.W_OK | fsConstants.X_OK);
            return [];
          } catch (e) {
            // ENOENT: no such folder yet, which the first write makes
            const why = UNWRITABLE[errnoOf(e) ?? ""];
            return why === undefined
              ? []
              : [
                  bardoError(
                    "BAD_FILE",
                    `${folder}/ cannot be written: ${why}.`,
                    "Give it write and search (execute) permission for the user who runs Bardo: until then every command that writes there fails.",
                    `${folder}/`,
                  ),
                ];
          }
        }),
  );

  const ensureDir = (rel: string) =>
    fs
      .makeDirectory(path.dirname(abs(rel)), { recursive: true })
      .pipe(
        Effect.mapError((e) =>
          fileFailure(
            rel.slice(0, rel.lastIndexOf("/") + 1) || rel,
            "write",
            e,
          ),
        ),
      );

  // Windows: a rename can fail with EPERM (or a remove with Busy), so both are retried.
  const retryBusy = <A, E, R>(op: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      for (let attempt = 1; ; attempt++) {
        const r = yield* Effect.result(op);
        if (r._tag === "Success") return r.success;
        if (attempt >= 10 || !isTag(r.failure, "PermissionDenied", "Busy"))
          return yield* Effect.fail(r.failure);
        yield* Effect.sleep(`${attempt * 20} millis`);
      }
    });

  const syncDir = (rel: string) =>
    Effect.scoped(
      Effect.gen(function* () {
        const dir = yield* fs.open(path.dirname(abs(rel)), { flag: "r" });
        yield* dir.sync;
      }),
    ).pipe(Effect.ignore); // not possible on every platform (Windows); best effort

  const writeAtomic = (rel: string, content: string | Uint8Array) =>
    Effect.gen(function* () {
      texts.delete(rel);
      forget(rel);
      yield* mustContain(rel);
      yield* ensureDir(rel);
      const staged = yield* Effect.try({
        try: () => stage(abs(rel), content, campaignRoot()),
        catch: (e) => fileFailure(rel, "write", e),
      });
      if (staged === "outside")
        return yield* bardoError(
          "BAD_FILE",
          `${rel} leads outside the campaign through a symbolic link.`,
          "Replace the link with a real file or folder.",
          rel,
        );
      let renamed = false;
      yield* retryBusy(fs.rename(staged.tmp, staged.target)).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            renamed = true;
          }),
        ),
        Effect.onError(() => Effect.sync(() => removeTemp(staged.tmp))),
        Effect.ensuring(Effect.sync(() => releaseStaged(staged, renamed))),
      );
      if (staged.dir === null) yield* syncDir(rel);
    }).pipe(Effect.mapError((e) => fileFailure(rel, "write", e)));

  const remove = (rel: string) =>
    Effect.gen(function* () {
      texts.delete(rel);
      forget(rel);
      yield* mustContain(rel);
      yield* retryBusy(fs.remove(abs(rel))).pipe(
        Effect.catchIf(
          (e) => isTag(e, "NotFound"),
          () => Effect.void,
        ),
      );
    }).pipe(Effect.mapError((e) => fileFailure(rel, "write", e)));

  const logRefusal = (rel: string, why: AppendRefusal) =>
    why === "linked"
      ? bardoError(
          "BAD_FILE",
          `${rel} has another name (a hard link), so Bardo will not append to it.`,
          "Replace it with a copy of its own (copy the file, remove the original, rename the copy).",
        )
      : bardoError(
          "BAD_FILE",
          `${rel} is not a regular file.`,
          nonFileHint(rel),
        );

  const appendNew = (rel: string, wanted: readonly string[]) =>
    Effect.gen(function* () {
      const text = (yield* onDisk(rel)) ?? "";
      const add = wanted.filter((l) => !hasLine(text, l));
      if (!add.length) return;
      yield* mustContain(rel);
      yield* ensureDir(rel);
      let prefix = text !== "" && !text.endsWith("\n") ? "\n" : "";
      // a torn last line that begins the first line to add is that line, cut off by a crash
      // while it was written: cut it off at its first byte and write the whole line (#73)
      const first = add[0];
      if (prefix !== "" && first !== undefined) {
        const bytes = yield* Effect.try({
          try: () => readFileSync(abs(rel)),
          catch: (e) => fileFailure(rel, "write", e),
        });
        const torn = tornTail(bytes);
        if (cutFrom(first, torn)) {
          yield* Effect.try({
            try: () => truncateSync(abs(rel), bytes.length - torn.length),
            catch: (e) => fileFailure(rel, "write", e),
          });
          prefix = "";
        }
      }
      forget(rel);
      const refused = yield* Effect.try({
        try: () =>
          appendTo(abs(rel), prefix + add.map((l) => `${l}\n`).join("")),
        catch: (e) => fileFailure(rel, "write", e),
      });
      if (refused) return yield* logRefusal(rel, refused);
    }).pipe(Effect.mapError((e) => fileFailure(rel, "write", e)));

  return {
    contained,
    mustContain,
    nonFile,
    mustBeFileOrAbsent,
    ownFilesSound,
    ownFileProblems,
    unwritableFolders,
    retryBusy,
    writeAtomic,
    remove,
    appendNew,
  };
};
