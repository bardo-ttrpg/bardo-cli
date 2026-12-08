import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, readlinkSync } from "node:fs";
import { hostname } from "node:os";
import { isRecord, type Warning } from "@bardo/core";
import { Effect, type FileSystem } from "effect";
import { type BardoError, bardoError } from "./errors.ts";
import { release as releaseStaged, removeTemp, stage } from "./files.ts";
import { sha256Hex } from "./hash.ts";

const LOCK_WAIT_MS = 5000;

const LOCK_UNVERIFIABLE_MS = 10 * 60_000;

const LOCK = ".bardo/lock";

const errnoCode = (e: unknown): unknown => (isRecord(e) ? e.code : undefined);

/** The fields of a lock file, or null when its text is not a JSON object. */
const lockFields = (text: string): Record<string, unknown> | null => {
  try {
    const o: unknown = JSON.parse(text);
    return isRecord(o) ? o : null;
  } catch {
    return null;
  }
};

/**
 * When process `pid` started, which tells it from a later process given the same PID, or null
 * where that cannot be read. Linux: /proc/<pid>/stat, field 22. macOS: `ps -o lstart=`, a date
 * to the second, in UTC and the C locale so that every command reads the same text; two
 * processes started in the same second look the same, which keeps the lock held. Windows has
 * no cheap equivalent (a native module or a slow PowerShell call): there a lock naming a live
 * PID on this host stays held while that PID lives, whichever process has it now.
 */
export const startOf = (
  pid: number,
  platform: NodeJS.Platform = process.platform,
): number | string | null => {
  try {
    if (platform === "darwin") {
      const out = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
        encoding: "utf8",
        timeout: 1000,
        stdio: ["ignore", "pipe", "ignore"],
        env: { ...process.env, LC_ALL: "C", TZ: "UTC0" },
      })
        .trim()
        .replace(/\s+/g, " ");
      return /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \d\d:\d\d:\d\d \d{4}$/.test(
        out,
      )
        ? out
        : null;
    }
    if (platform !== "linux") return null;
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const start = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]);
    return Number.isSafeInteger(start) ? start : null;
  } catch {
    return null;
  }
};

/** A temp file a lock file was written to before it was linked into place (files.ts `stage`). */
const LOCK_TEMP = /^lock(?:\.steal-[0-9a-f]{16})?\.\d+\.[0-9a-f]{8}\.tmp$/;
/** How old a lock temp file must be to be left over: no command waits for the lock that long. */
const LOCK_TEMP_LEFT_MS = 60_000;

export const lockOf = (deps: {
  readonly fs: FileSystem.FileSystem;
  readonly abs: (rel: string) => string;
  readonly now: () => Date;
  readonly fault: (step: string) => Effect.Effect<void, unknown>;
  readonly campaignRoot: () => string;
  readonly readRaw: (rel: string) => Effect.Effect<string | null, BardoError>;
  readonly remove: (rel: string) => Effect.Effect<void, BardoError>;
  readonly mustContain: (rel: string) => Effect.Effect<void, BardoError>;
  readonly retryBusy: <A, E, R>(
    op: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R>;
  readonly isTag: (e: unknown, ...tags: string[]) => boolean;
  readonly fileFailure: (
    rel: string,
    access: "read" | "write",
    e: unknown,
  ) => BardoError;
  readonly options: {
    readonly lockWaitMs?: number;
    readonly warn?: (w: Warning) => void;
  };
}) => {
  const {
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
  } = deps;

  const host = hostname();
  const ns = (() => {
    try {
      return readlinkSync("/proc/self/ns/pid");
    } catch {
      return undefined;
    }
  })();
  // read when a lock is first taken: on macOS it costs a ps
  let start: ReturnType<typeof startOf> | undefined;
  const lockBody = (token: string) => {
    if (start === undefined) start = startOf(process.pid);
    return JSON.stringify({
      pid: process.pid,
      host,
      ns,
      start,
      ts: now().getTime(),
      token,
    });
  };
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      return errnoCode(e) === "EPERM";
    }
  };
  const mtimeAge = (rel: string) =>
    fs.stat(abs(rel)).pipe(
      Effect.map((s) =>
        s.mtime._tag === "Some" ? now().getTime() - s.mtime.value.getTime() : 0,
      ),
      Effect.orElseSucceed(() => 0),
    );
  // The start read for the last lock text checked: its holder's start cannot change while it
  // lives, and a dead holder is caught first, so a command waiting on a live lock reads it
  // once (on macOS each read costs a ps).
  let checked: { text: string; is: ReturnType<typeof startOf> } | undefined;
  const takeover = (text: string | null, rel: string) =>
    Effect.gen(function* () {
      if (text === null) return null;
      const l = lockFields(text);
      const pid = l?.pid;
      const lockHost = l?.host;
      const ts = l?.ts;
      if (
        lockHost === host &&
        l?.ns === ns &&
        typeof pid === "number" &&
        Number.isSafeInteger(pid) &&
        pid > 0
      ) {
        if (!alive(pid)) return { ok: true } as const;
        // a start time unknown on either side (an older lock, a hidden /proc, no ps), or of
        // another kind than this system reads, is no mismatch; it is read only now, as on
        // macOS that costs a ps
        const was = l?.start;
        if (typeof was !== "number" && typeof was !== "string") return null;
        if (checked?.text !== text) checked = { text, is: startOf(pid) };
        const is = checked.is;
        return is === null || typeof is !== typeof was || was === is
          ? null
          : ({ ok: true } as const);
      }
      const at = now().getTime();
      // A time in the future (or no whole number of milliseconds) is no age: the file's is used.
      const age =
        typeof lockHost === "string" &&
        typeof ts === "number" &&
        Number.isSafeInteger(ts) &&
        ts >= 0 &&
        ts <= at
          ? at - ts
          : yield* mtimeAge(rel);
      if (age <= LOCK_UNVERIFIABLE_MS) return null;
      const minutes = Math.floor(age / 60_000);
      const shownHost =
        typeof lockHost === "string" && /^[\w.-]{1,64}$/.test(lockHost)
          ? ` (${lockHost})`
          : "";
      const message =
        typeof lockHost === "string"
          ? `Took over a campaign lock from another computer or sandbox${shownHost}, ${minutes} minutes old. If a bardo command is still running there, its changes may conflict: run bardo check.`
          : `Took over a campaign lock that could not be read, ${minutes} minutes old. Run bardo check.`;
      return {
        ok: true,
        warning: { code: "LOCK_TAKEN_OVER", message, path: LOCK },
      } as const;
    });
  /**
   * Runs `use` with `create`, which creates the lock file `rel` holding `body` and fails with
   * AlreadyExists while it exists. The body is written and synced once, to a temp file in
   * `.bardo/`, and each `create` links it to `rel`: the lock never exists without its body,
   * which an empty lock (a command stopped between creating and writing it) lacked, so it
   * could not be checked and was held for 10 minutes. The temp file is removed when `use`
   * ends; one left by a stopped command is removed by a command that takes the lock once it
   * is a minute old.
   */
  const withLockFile = <A, E>(
    rel: string,
    body: string,
    use: (create: Effect.Effect<void, unknown>) => Effect.Effect<A, E>,
  ) =>
    Effect.gen(function* () {
      const staged = yield* Effect.try({
        try: () => stage(abs(rel), body, campaignRoot()),
        catch: (e) => fileFailure(rel, "write", e),
      });
      if (staged === "outside")
        return yield* bardoError(
          "BAD_FILE",
          `${rel} leads outside the campaign through a symbolic link.`,
          "Replace the link with a real folder.",
        );
      let linked = false;
      let noLink = false;
      const create = Effect.gen(function* () {
        yield* fault("lock-temp").pipe(Effect.orDie);
        if (!noLink) {
          // Windows: linking to a lock another command is deleting fails with EPERM, which is
          // retried; elsewhere EPERM is a file system without hard links, which is not
          const link = fs.link(staged.tmp, staged.target);
          const got = yield* Effect.result(
            process.platform === "win32" ? retryBusy(link) : link,
          );
          if (got._tag === "Success") {
            linked = true;
            return;
          }
          if (isTag(got.failure, "AlreadyExists"))
            return yield* Effect.fail(got.failure);
          noLink = true;
        }
        // A file system without hard links (FAT, some network shares), or a temp file another
        // command removed: from then on the lock is opened and written as before, which a
        // command stopped in between leaves empty.
        yield* Effect.scoped(
          Effect.gen(function* () {
            const f = yield* retryBusy(fs.open(abs(rel), { flag: "wx" }));
            yield* f.writeAll(new TextEncoder().encode(body));
            yield* f.sync;
          }),
        );
      });
      return yield* use(create).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            removeTemp(staged.tmp);
            releaseStaged(staged, linked);
          }),
        ),
      );
    });
  /**
   * Removes lock temp files older than LOCK_TEMP_LEFT_MS, which stopped commands left; a
   * younger one may be a waiting command's, here or on another host. Best effort.
   */
  const clearLockTemps = fs.readDirectory(abs(".bardo")).pipe(
    Effect.flatMap((names) =>
      Effect.forEach(
        names.filter((n) => LOCK_TEMP.test(n)),
        (n) =>
          Effect.gen(function* () {
            const rel = `.bardo/${n}`;
            if ((yield* mtimeAge(rel)) > LOCK_TEMP_LEFT_MS) yield* remove(rel);
          }).pipe(Effect.ignore),
        { discard: true },
      ),
    ),
    Effect.ignore,
  );
  const clearAbandoned = (
    target: string,
    seen: string,
    depth = 0,
  ): Effect.Effect<void, BardoError> =>
    Effect.gen(function* () {
      const guard = `${LOCK}.steal-${sha256Hex(seen).slice(0, 16)}`;
      const token = randomBytes(8).toString("hex");
      const got = yield* Effect.result(
        withLockFile(guard, lockBody(token), (create) => create),
      );
      if (got._tag === "Failure") {
        if (!isTag(got.failure, "AlreadyExists"))
          return yield* fileFailure(guard, "write", got.failure);
        const held = yield* readRaw(guard);
        if (
          depth < 4 &&
          held !== null &&
          (yield* takeover(held, guard)) !== null
        )
          yield* clearAbandoned(guard, held, depth + 1);
        return;
      }
      yield* Effect.gen(function* () {
        const again = yield* readRaw(target);
        const t = again === seen ? yield* takeover(again, target) : null;
        if (t) {
          yield* remove(target);
          if (t.warning && target === LOCK) options.warn?.(t.warning);
        }
      }).pipe(
        Effect.ensuring(
          Effect.gen(function* () {
            if (yield* holds(guard, token)) yield* remove(guard);
          }).pipe(Effect.ignore),
        ),
      );
    });

  const acquire = Effect.gen(function* () {
    yield* mustContain(LOCK);
    yield* fs
      .makeDirectory(abs(".bardo"), { recursive: true })
      .pipe(Effect.mapError((e) => fileFailure(".bardo/", "write", e)));
    const token = randomBytes(8).toString("hex");
    const deadline = Date.now() + (options.lockWaitMs ?? LOCK_WAIT_MS);
    return yield* withLockFile(LOCK, lockBody(token), (create) =>
      Effect.gen(function* () {
        for (;;) {
          const got = yield* Effect.result(create);
          if (got._tag === "Success") {
            yield* clearLockTemps;
            return token;
          }
          if (!isTag(got.failure, "AlreadyExists"))
            return yield* fileFailure(LOCK, "write", got.failure);
          const seen = yield* readRaw(LOCK);
          if (seen === null) continue;
          if ((yield* takeover(seen, LOCK)) !== null) {
            yield* clearAbandoned(LOCK, seen);
            if ((yield* readRaw(LOCK)) !== seen) continue;
          }
          if (Date.now() > deadline)
            return yield* bardoError(
              "LOCK_TIMEOUT",
              undefined,
              "Try again. Bardo never takes the lock from a running command; if none is running, remove .bardo/lock by hand.",
            );
          yield* Effect.sleep(`${10 + Math.floor(Math.random() * 30)} millis`);
        }
      }),
    );
  });
  const owns = (token: string) => holds(LOCK, token);
  function holds(rel: string, token: string) {
    return Effect.gen(function* () {
      const text = yield* readRaw(rel).pipe(Effect.orElseSucceed(() => null));
      if (text === null) return false;
      return lockFields(text)?.token === token;
    });
  }
  const own = (token: string) =>
    Effect.gen(function* () {
      if (!(yield* owns(token))) return yield* bardoError("LOCK_LOST");
    });
  const release = (token: string) =>
    Effect.gen(function* () {
      if (yield* owns(token)) yield* remove(LOCK);
    }).pipe(Effect.ignore);

  return { acquire, own, release, takeover };
};
