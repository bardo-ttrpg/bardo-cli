// Mutation tests for lock.ts (#60): the lock driven directly,
// with a real folder and injected file failures. In-process, no build needed.
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { delimiter, join } from "node:path";
import type { Warning } from "@bardo/core";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, FileSystem, PlatformError } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bardoError } from "../src/errors.ts";
import { sha256Hex } from "../src/hash.ts";
import { lockOf, startOf } from "../src/lock.ts";
import { cleanup, PID_NS, tempDir } from "./helpers.ts";

const posix = process.platform !== "win32";
const asUser = posix && process.getuid?.() !== 0;
const NOW = Date.parse("2026-06-01T12:00:00Z");
const MIN = 60_000;

let dir = "";
beforeEach(() => {
  // resolved, as the store's campaign root is: macOS's temp folder is behind a link
  dir = realpathSync.native(tempDir("bardo-lock-"));
  mkdirSync(join(dir, ".bardo"));
});
afterEach(() => cleanup(dir));

const at = (rel: string) => join(dir, rel);
const put = (rel: string, text: string, ageMs = 0) => {
  writeFileSync(at(rel), text);
  const t = new Date(NOW - ageMs);
  utimesSync(at(rel), t, t);
};
const read = (rel: string) =>
  existsSync(at(rel)) ? readFileSync(at(rel), "utf8") : null;
const guardOf = (text: string) =>
  `.bardo/lock.steal-${sha256Hex(text).slice(0, 16)}`;

const denied = (method: string) =>
  PlatformError.systemError({
    _tag: "PermissionDenied",
    module: "FileSystem",
    method,
  });
const isTag = (e: unknown, ...tags: string[]) =>
  e instanceof PlatformError.PlatformError && tags.includes(e.reason._tag);

interface Opts {
  readonly lockWaitMs?: number;
  readonly fs?: (real: FileSystem.FileSystem) => Partial<FileSystem.FileSystem>;
  readonly readRaw?: (rel: string, text: string | null) => string | null;
}
const run = <A, E>(
  opts: Opts,
  use: (
    lock: ReturnType<typeof lockOf>,
    warnings: Warning[],
  ) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const real = yield* FileSystem.FileSystem;
      const warnings: Warning[] = [];
      const lock = lockOf({
        fs: { ...real, ...opts.fs?.(real) },
        abs: at,
        now: () => new Date(NOW),
        fault: () => Effect.void,
        campaignRoot: () => dir,
        readRaw: (rel) =>
          Effect.sync(() => {
            const text = read(rel);
            return opts.readRaw ? opts.readRaw(rel, text) : text;
          }),
        remove: (rel) => Effect.sync(() => rmSync(at(rel), { force: true })),
        mustContain: () => Effect.void,
        retryBusy: (op) => op,
        isTag,
        fileFailure: (rel, access) =>
          bardoError("BAD_FILE", `${access} ${rel}`),
        options: {
          lockWaitMs: opts.lockWaitMs ?? -1,
          warn: (w) => warnings.push(w),
        },
      });
      return yield* use(lock, warnings);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
const failure = async (opts: Opts) => {
  const r = await run(opts, (l) => Effect.result(l.acquire));
  if (r._tag === "Success") throw new Error("expected a failure");
  return r.failure;
};

const deadPid = () =>
  Number(
    execFileSync(
      process.execPath,
      ["-e", "process.stdout.write(String(process.pid))"],
      { encoding: "utf8" },
    ),
  );
/** A lock of this host and namespace. */
const mine = (pid: number, more: object = {}) =>
  JSON.stringify({ pid, host: hostname(), ns: PID_NS, ...more });
const away = (more: object = {}) =>
  JSON.stringify({ pid: 1, host: "elsewhere", ts: NOW - 11 * MIN, ...more });

const takeover = (text: string | null, ageMs?: number) => {
  if (ageMs !== undefined) put(".bardo/lock", text ?? "", ageMs);
  return run({}, (l) => l.takeover(text, ".bardo/lock"));
};

describe("takeover", () => {
  it("has nothing to take when there is no lock, or its file is gone", async () => {
    expect(await takeover(null)).toBeNull();
    expect(await takeover("not json")).toBeNull();
  });

  it("goes by the holder's process on this host and namespace", async () => {
    expect(await takeover(mine(process.pid))).toBeNull();
    expect(await takeover(mine(deadPid()))).toEqual({ ok: true });
    // another host or namespace with a dead pid and a fresh time stays held
    const fresh = { pid: deadPid(), ts: NOW };
    expect(await takeover(away(fresh), 0)).toBeNull();
    expect(
      await takeover(mine(fresh.pid, { ns: "pid:[0]", ts: NOW }), 0),
    ).toBeNull();
  });

  it("does not ask about a pid that is no process id", async () => {
    for (const pid of [0, -1, 1.5]) {
      const got = await takeover(mine(pid, { ts: NOW - 11 * MIN }), 0);
      expect(got, String(pid)).toMatchObject({ ok: true });
      expect(got).toHaveProperty("warning");
    }
  });

  it.skipIf(!asUser)(
    "counts a process it may not signal as alive",
    async () => {
      expect(await takeover(mine(1))).toBeNull();
    },
  );

  it.skipIf(startOf(process.pid) === null)(
    "takes the lock of a pid that another process now has",
    async () => {
      const is = startOf(process.pid);
      const other = typeof is === "number" ? is + 1 : `${is}x`;
      const otherKind = typeof is === "number" ? "then" : 1;
      expect(await takeover(mine(process.pid, { start: is }))).toBeNull();
      expect(await takeover(mine(process.pid, { start: other }))).toEqual({
        ok: true,
      });
      expect(
        await takeover(mine(process.pid, { start: otherKind })),
      ).toBeNull();
      expect(await takeover(mine(process.pid, { start: true }))).toBeNull();
    },
  );

  it("takes another computer's lock after 10 minutes, and says whose and how old", async () => {
    expect(await takeover(away({ ts: NOW - 10 * MIN }))).toBeNull();
    expect(await takeover(away({ ts: NOW - 10 * MIN - 1 }))).not.toBeNull();
    expect(await takeover(away())).toEqual({
      ok: true,
      warning: {
        code: "LOCK_TAKEN_OVER",
        message:
          "Took over a campaign lock from another computer or sandbox (elsewhere), 11 minutes old. If a bardo command is still running there, its changes may conflict: run bardo check.",
        path: ".bardo/lock",
      },
    });
  });

  it("leaves out a host name that is not a plain one", async () => {
    for (const host of ["a b", " ab", "ab ", "h".repeat(65)]) {
      const got = await takeover(away({ host }));
      expect(got, host).toHaveProperty(
        "warning.message",
        expect.stringContaining("or sandbox, 11 minutes old."),
      );
    }
  });

  it("goes by the file's age when the lock cannot be read", async () => {
    expect(await takeover("null", 10 * MIN)).toBeNull();
    expect(await takeover("null", 12 * MIN)).toEqual({
      ok: true,
      warning: {
        code: "LOCK_TAKEN_OVER",
        message:
          "Took over a campaign lock that could not be read, 12 minutes old. Run bardo check.",
        path: ".bardo/lock",
      },
    });
  });

  it("goes by the file's age when the lock's time is no age", async () => {
    const old = NOW - 11 * MIN;
    for (const bad of [
      { ts: NOW + 1 },
      { ts: -1 },
      { ts: old + 0.5 },
      { ts: String(old) },
      { host: 7, ts: old },
    ]) {
      expect(await takeover(away(bad), 0), JSON.stringify(bad)).toBeNull();
      expect(await takeover(away(bad), 11 * MIN)).not.toBeNull();
    }
    // a time of now is an age, so the file's is not looked at
    expect(await takeover(away({ ts: NOW }), 11 * MIN)).toBeNull();
  });
});

describe.skipIf(!posix)("startOf as on macOS", () => {
  const ps = (line: string) => {
    put("ps", `#!/bin/sh\necho '${line}'\n`);
    chmodSync(at("ps"), 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${dir}${delimiter}${path}`;
    try {
      return startOf(1, "darwin");
    } finally {
      process.env.PATH = path;
    }
  };

  it("takes exactly a C-locale date, its spaces collapsed", () => {
    expect(ps("  Mon Jun  1 12:00:00 2026  ")).toBe("Mon Jun 1 12:00:00 2026");
    expect(ps("x Mon Jun 1 12:00:00 2026")).toBeNull();
    expect(ps("Mon Jun 1 12:00:00 2026 x")).toBeNull();
  });

  it("asks ps for the C locale and UTC", () => {
    put(
      "ps",
      '#!/bin/sh\n[ "$LC_ALL $TZ" = "C UTC0" ] && echo "Mon Jun 1 12:00:00 2026"\n',
    );
    chmodSync(at("ps"), 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${dir}${delimiter}${path}`;
    try {
      expect(startOf(1, "darwin")).toBe("Mon Jun 1 12:00:00 2026");
    } finally {
      process.env.PATH = path;
    }
  });
});

describe("acquire", () => {
  it("writes who holds it, and only its holder releases it", async () => {
    await run({}, (l) =>
      Effect.gen(function* () {
        const token = yield* l.acquire;
        expect(JSON.parse(read(".bardo/lock") ?? "")).toEqual({
          pid: process.pid,
          host: hostname(),
          ns: PID_NS,
          start: startOf(process.pid),
          ts: NOW,
          token,
        });
        yield* l.own(token);
        yield* l.release("another");
        expect(existsSync(at(".bardo/lock"))).toBe(true);
        expect((yield* Effect.flip(l.own("another"))).code).toBe("LOCK_LOST");
        yield* l.release(token);
        expect(existsSync(at(".bardo/lock"))).toBe(false);
        expect((yield* Effect.flip(l.own(token))).code).toBe("LOCK_LOST");
      }),
    );
  });

  it("gives up on a live holder after the wait it was given", async () => {
    put(".bardo/lock", mine(process.pid));
    expect(await failure({ lockWaitMs: 100 })).toMatchObject({
      code: "LOCK_TIMEOUT",
      hint: "Try again. Bardo never takes the lock from a running command; if none is running, remove .bardo/lock by hand.",
    });
    expect(read(".bardo/lock")).toBe(mine(process.pid));
  });

  it("removes only lock temp files older than a minute", async () => {
    const old = [
      ".bardo/lock.1.0123abcd.tmp",
      ".bardo/lock.steal-0123456789abcdef.22.0123abcd.tmp",
    ];
    const kept = [
      ".bardo/xlock.1.0123abcd.tmp",
      ".bardo/lock.1.0123abcd.tmpx",
      ".bardo/state.json",
    ];
    for (const f of [...old, ...kept]) put(f, "", MIN + 1);
    put(".bardo/lock.2.0123abcd.tmp", "", MIN);
    await run({}, (l) => l.acquire);
    for (const f of old) expect(existsSync(at(f)), f).toBe(false);
    for (const f of [...kept, ".bardo/lock.2.0123abcd.tmp"])
      expect(existsSync(at(f)), f).toBe(true);
  });

  it("tries again at once when the lock went as it was being read", async () => {
    put(".bardo/lock", mine(process.pid));
    await run(
      {
        readRaw: (rel, text) => {
          if (rel !== ".bardo/lock") return text;
          rmSync(at(rel), { force: true });
          return null;
        },
      },
      (l) => l.acquire,
    );
    expect(read(".bardo/lock")).not.toBe(mine(process.pid));
  });

  it("takes a gone holder's lock at once, leaving no guard and warning once", async () => {
    const text = away();
    put(".bardo/lock", text);
    await run({}, (l, warnings) =>
      Effect.gen(function* () {
        yield* l.acquire;
        expect(warnings.map((w) => w.code)).toEqual(["LOCK_TAKEN_OVER"]);
      }),
    );
    expect(existsSync(at(guardOf(text)))).toBe(false);
  });

  it("leaves the lock to the command that holds its guard", async () => {
    const text = mine(deadPid());
    put(".bardo/lock", text);
    put(guardOf(text), mine(process.pid));
    expect((await failure({})).code).toBe("LOCK_TIMEOUT");
    expect(read(".bardo/lock")).toBe(text);
    expect(read(guardOf(text))).toBe(mine(process.pid));
  });

  it("leaves a lock that changed while it took the guard", async () => {
    const text = mine(deadPid());
    put(".bardo/lock", text);
    let reads = 0;
    const r = await run(
      {
        readRaw: (rel, t) =>
          rel === ".bardo/lock" && ++reads === 2 ? mine(process.pid) : t,
      },
      (l) => Effect.result(l.acquire),
    );
    // the lock is unchanged on disk, so this pass ends without taking it
    expect(r._tag).toBe("Failure");
    expect(read(".bardo/lock")).toBe(text);
    expect(existsSync(at(guardOf(text)))).toBe(false);
  });

  it("removes no guard that another command has since made its own", async () => {
    const text = mine(deadPid());
    put(".bardo/lock", text);
    await run(
      { readRaw: (rel, t) => (rel === guardOf(text) ? mine(process.pid) : t) },
      (l) => l.acquire,
    );
    expect(existsSync(at(guardOf(text)))).toBe(true);
  });

  /** A gone holder's lock under `n` guards, each left by a gone command. */
  const chain = (n: number) => {
    const pid = deadPid();
    let text = mine(pid);
    put(".bardo/lock", text);
    const guards: string[] = [];
    for (let i = 0; i < n; i++) {
      const guard = guardOf(text);
      text = away({ token: String(i) });
      put(guard, text);
      guards.push(guard);
    }
    return guards;
  };

  it("clears a guard left under four others, and no deeper, warning for none", async () => {
    const four = chain(4);
    await run({}, (l, warnings) =>
      Effect.gen(function* () {
        yield* Effect.result(l.acquire);
        expect(warnings).toEqual([]);
      }),
    );
    expect(four.map((g) => existsSync(at(g)))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    for (const g of four) rmSync(at(g), { force: true });
    const five = chain(5);
    expect((await failure({})).code).toBe("LOCK_TIMEOUT");
    expect(five.map((g) => existsSync(at(g)))).toEqual(Array(5).fill(true));
  });

  it("keeps trying to link while another command holds the lock", async () => {
    put(".bardo/lock", mine(process.pid));
    let links = 0;
    await failure({
      // long enough that a slow first pass cannot use the whole wait
      lockWaitMs: 2000,
      fs: (real) => ({
        link: (from, to) => {
          links++;
          return real.link(from, to);
        },
      }),
    });
    expect(links).toBeGreaterThan(1);
  });

  it("writes the lock itself where the file system has no hard links", async () => {
    const token = await run(
      { fs: () => ({ link: () => Effect.fail(denied("link")) }) },
      (l) => l.acquire,
    );
    expect(JSON.parse(read(".bardo/lock") ?? "")).toHaveProperty(
      "token",
      token,
    );
  });

  const noCreate = (only: (path: string) => boolean): Opts => ({
    fs: (real) => ({
      link: (from, to) =>
        only(to) ? Effect.fail(denied("link")) : real.link(from, to),
      open: (path, o) =>
        only(path) ? Effect.fail(denied("open")) : real.open(path, o),
    }),
  });

  it("names the lock it could not create", async () => {
    const got = await failure(noCreate((p) => p.endsWith("lock")));
    expect(got.message).toBe("write .bardo/lock");
  });

  it("names the guard it could not create", async () => {
    const text = mine(deadPid());
    put(".bardo/lock", text);
    const got = await failure(noCreate((p) => p.includes(".steal-")));
    expect(got.message).toBe(`write ${guardOf(text)}`);
  });

  it("names .bardo/ when it is a file", async () => {
    rmSync(at(".bardo"), { recursive: true });
    put(".bardo", "");
    expect((await failure({})).message).toBe("write .bardo/");
  });

  it.skipIf(!asUser)(
    "names the lock when nothing can be written beside it",
    async () => {
      chmodSync(at(".bardo"), 0o500);
      try {
        expect((await failure({})).message).toBe("write .bardo/lock");
      } finally {
        chmodSync(at(".bardo"), 0o700);
      }
    },
  );

  it.skipIf(!posix)("refuses a .bardo linked out of the campaign", async () => {
    const outside = tempDir("bardo-lock-out-");
    try {
      rmSync(at(".bardo"), { recursive: true });
      symlinkSync(outside, at(".bardo"));
      expect(await failure({})).toMatchObject({
        code: "BAD_FILE",
        message:
          ".bardo/lock leads outside the campaign through a symbolic link.",
        hint: "Replace the link with a real folder.",
      });
    } finally {
      cleanup(outside);
    }
  });
});
