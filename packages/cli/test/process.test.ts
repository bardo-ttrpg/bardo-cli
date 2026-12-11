// Real processes: the lock, the journal and the logs must hold up when commands race or die.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startOf as readStart } from "../src/store.ts";
import {
  bardoBin,
  bardoBinAsync,
  cleanup,
  copyExample,
  ENTRY,
  lines,
  PID_NS,
  snapshot,
  spawnBounded,
} from "./helpers.ts";
import { SLOW } from "./slow.ts";

const dirs: string[] = [];
const campaign = () => {
  const d = copyExample();
  dirs.push(join(d, ".."));
  return d;
};
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop() as string);
});
// The pid of a process that has exited.
const deadPid = () =>
  spawnBounded(process.execPath, ["-e", "process.exit(0)"]).pid as number;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const BWRAP = ["--unshare-pid", "--dev-bind", "/", "/", "--proc", "/proc"];
const bwrapRuns =
  spawnBounded("bwrap", [...BWRAP, process.execPath, "-e", "0"]).status === 0;

// Event and dice lines without their wall-clock times and dice values, for comparing runs.
const logOf = (dir: string) => ({
  events: lines(join(dir, ".bardo/events.jsonl")).map((e) => ({
    seq: e.seq,
    command: e.command,
    files: e.files,
    rolls: e.rolls,
    undoes: e.undoes,
  })),
  dice: lines(join(dir, ".bardo/dice.jsonl")).map((d) => ({
    id: d.id,
    type: d.type,
    seq: d.seq,
    reason: d.reason,
  })),
});

describe("concurrency", () => {
  it(
    "8 concurrent rolls lose no log lines",
    async () => {
      const dir = campaign();
      const runs = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          bardoBinAsync(
            dir,
            ["roll", "1d20", "--reason", `race ${i}`, "--json"],
            {
              // eight in a queue for one lock can pass the 5 s wait on a slow runner: this tests
              // that no line is lost, not how long the last one waits
              BARDO_TESTING: "1",
              BARDO_LOCK_WAIT_MS: "30000",
            },
          ),
        ),
      );
      for (const r of runs) expect(r.code, r.stderr + r.stdout).toBe(0);
      const events = lines(join(dir, ".bardo/events.jsonl"));
      const dice = lines(join(dir, ".bardo/dice.jsonl"));
      expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(dice).toHaveLength(8);
      expect(new Set(dice.map((d) => d.reason)).size).toBe(8);
      expect(dice.map((d) => d.seq).sort((a, b) => a - b)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8,
      ]);
      expect(
        JSON.parse(readFileSync(join(dir, ".bardo/state.json"), "utf8"))
          .revision,
      ).toBe(8);
      expect(existsSync(join(dir, ".bardo/lock"))).toBe(false);
      expect(bardoBin(dir, ["check", "--json"]).json).toMatchObject({
        ok: true,
        data: { errors: [] },
      });
    },
    60_000 * SLOW,
  );

  const together = (dir: string, argv: string[], n: number) =>
    Promise.all(
      Array.from({ length: n }, () =>
        bardoBinAsync(dir, argv, {
          BARDO_TESTING: "1",
          BARDO_LOCK_WAIT_MS: "30000",
        }),
      ),
    );
  const pausesOf = (dir: string, action: string) =>
    lines(join(dir, ".bardo/events.jsonl")).filter(
      (e) => e.command === "pause" && e.data?.action === action,
    ).length;

  it(
    "parallel pause and resume commands each record one event (#196)",
    async () => {
      const dir = campaign();
      bardoBin(dir, ["record", "One."]);
      const paused = await together(dir, ["pause"], 4);
      for (const r of paused) expect(r.code, r.stderr + r.stdout).toBe(0);
      expect(pausesOf(dir, "pause")).toBe(1);
      const resumed = await together(dir, ["resume"], 4);
      for (const r of resumed) expect(r.code, r.stderr + r.stdout).toBe(0);
      expect(pausesOf(dir, "resume")).toBe(1);
    },
    60_000 * SLOW,
  );

  it(
    "parallel gm rolls of one expression each get the REROLL warning but the first (#216)",
    async () => {
      const dir = campaign();
      const runs = await together(
        dir,
        ["roll", "1d20", "--gm", "--reason", "same", "--json"],
        4,
      );
      for (const r of runs) expect(r.code, r.stderr + r.stdout).toBe(0);
      const rerolls = runs.filter((r) =>
        JSON.stringify(r.json?.warnings ?? []).includes("REROLL"),
      );
      expect(rerolls).toHaveLength(3);
    },
    60_000 * SLOW,
  );
});

describe("crash recovery", () => {
  const steps = [
    "lock",
    "journal",
    "undo",
    "files",
    "state",
    "events",
    "dice",
    "clear",
  ];
  const turn = ["record", "Wren spots fresh mud on the cellar step.", "--json"];

  it(
    "a crash after any commit step leaves a campaign the next command repairs",
    () => {
      const reference = campaign();
      expect(
        bardoBin(reference, ["roll", "2d6", "--reason", "warm-up"]).code,
      ).toBe(0);
      expect(bardoBin(reference, turn).code).toBe(0);
      expect(
        bardoBin(reference, ["roll", "1d6", "--reason", "after"]).code,
      ).toBe(0);
      const want = snapshot(reference);
      const wantLog = logOf(reference);

      for (const step of steps) {
        const dir = campaign();
        expect(bardoBin(dir, ["roll", "2d6", "--reason", "warm-up"]).code).toBe(
          0,
        );
        const crashed = bardoBin(dir, turn, {
          BARDO_TESTING: "1",
          BARDO_TEST_FAULT: step,
        });
        expect(crashed.code, `crash at ${step}`).toBe(86);
        // The next command recovers: a crash before the journal loses the command, after it the
        // journal is replayed. Either way the files and logs are whole.
        const next = bardoBin(dir, ["roll", "1d6", "--reason", "after"]);
        expect(next.code, `${step}: ${next.stderr}`).toBe(0);
        expect(existsSync(join(dir, ".bardo/pending.json")), step).toBe(false);
        const log = logOf(dir);
        if (step === "lock") {
          // Nothing was written: the record is gone, the roll after it got its number.
          expect(
            log.events.map((e) => e.command),
            step,
          ).toEqual(["roll", "roll"]);
          expect(snapshot(dir).sessions).toBeUndefined();
        } else {
          expect(snapshot(dir), step).toEqual(want);
          expect(log, step).toEqual({
            events: wantLog.events,
            dice: wantLog.dice,
          });
        }
        const check = bardoBin(dir, ["check", "--json"]);
        expect(check.json, step).toMatchObject({
          ok: true,
          data: { errors: [] },
        });
      }
    },
    120_000 * SLOW,
  );

  // The replay is meant to be safe to repeat (#194): stop the command that recovers, too, at every
  // step, and let a third finish. Each of the 49 pairs must end as an uninterrupted run does.
  const first = [
    "journal",
    "undo",
    "files",
    "index",
    "state",
    "events",
    "dice",
  ];
  const second = ["undo", "files", "index", "state", "events", "dice", "clear"];
  it.each(first)(
    "a command stopped at %s, then the command that recovers it stopped at any step, then a third",
    (a) => {
      const reference = campaign();
      for (const argv of [
        ["roll", "2d6", "--reason", "warm-up"],
        turn,
        ["roll", "1d6", "--reason", "after"],
      ])
        expect(bardoBin(reference, argv).code).toBe(0);
      const want = snapshot(reference);
      const wantLog = logOf(reference);
      for (const b of second) {
        const dir = campaign();
        expect(bardoBin(dir, ["roll", "2d6", "--reason", "warm-up"]).code).toBe(
          0,
        );
        const crashed = bardoBin(dir, turn, {
          BARDO_TESTING: "1",
          BARDO_TEST_FAULT: a,
        });
        expect(crashed.code, `crash at ${a}`).toBe(86);
        const again = bardoBin(dir, ["roll", "1d6", "--reason", "after"], {
          BARDO_TESTING: "1",
          BARDO_TEST_FAULT: b,
        });
        expect(again.code, `${a} then ${b}`).toBe(86);
        const third = bardoBin(dir, ["roll", "1d6", "--reason", "after"]);
        expect(third.code, `${a} then ${b}: ${third.stderr}`).toBe(0);
        expect(existsSync(join(dir, ".bardo/pending.json")), `${a} ${b}`).toBe(
          false,
        );
        expect(snapshot(dir), `${a} then ${b}`).toEqual(want);
        expect(logOf(dir), `${a} then ${b}`).toEqual({
          events: wantLog.events,
          dice: wantLog.dice,
        });
        expect(
          bardoBin(dir, ["check", "--json"]).json,
          `${a} ${b}`,
        ).toMatchObject({ ok: true, data: { errors: [] } });
      }
    },
    120_000 * SLOW,
  );
});

describe("a stopped command's file edited by hand (#213)", () => {
  const stoppedMove = (step: string) => {
    const dir = campaign();
    const stopped = bardoBin(
      dir,
      ["move", "wren", "tamsin", "--to", "square", "--force", "--reason", "t"],
      { BARDO_TESTING: "1", BARDO_TEST_FAULT: step },
    );
    expect(stopped.code, stopped.stderr).toBe(86);
    const wren = join(dir, "characters/wren.md");
    const was = readFileSync(wren, "utf8");
    const edited = `${was}\nx\n`;
    writeFileSync(wren, edited);
    return { dir, wren, edited };
  };

  it.each(["undo", "files", "index", "state"])(
    "stopped at %s: bardo check --fix finishes it, keeps the edit, says what the file lacks, and nothing advises a backup",
    (step) => {
      const { dir, wren, edited } = stoppedMove(step);
      const refused = bardoBin(dir, ["time", "--json"]);
      expect(refused.json).toMatchObject({
        error: { code: "RECOVERY_CONFLICT" },
      });
      expect(JSON.stringify(refused.json)).toContain("check --fix");
      expect(JSON.stringify(refused.json)).not.toMatch(
        /Remove .bardo\/pending.json by hand/,
      );
      // the party view has one code for a stopped command, whatever state its files are in
      expect(bardoBin(dir, ["check", "--json"]).json).toMatchObject({
        data: { errors: [{ code: "PENDING_RECOVERY" }] },
      });
      expect(bardoBin(dir, ["check", "--gm", "--json"]).json).toMatchObject({
        data: { errors: [{ code: "RECOVERY_CONFLICT" }] },
      });
      const fixed = bardoBin(dir, ["check", "--fix", "--gm", "--json"]);
      expect(fixed.code, fixed.stdout + fixed.stderr).toBe(0);
      const kept = (fixed.json as unknown as { data: { kept: unknown[] } }).data
        .kept;
      if (step === "undo") {
        expect(kept).toHaveLength(1);
        expect(kept[0]).toMatchObject({ path: "characters/wren.md" });
        expect(JSON.stringify(kept[0])).toMatch(/at: /);
      } else expect(kept).toEqual([]);
      expect(existsSync(join(dir, ".bardo/pending.json"))).toBe(false);
      expect(readFileSync(wren, "utf8")).toBe(edited);
      const after = bardoBin(dir, ["check", "--json"]);
      expect(JSON.stringify(after.json)).not.toMatch(/backup|LOG_BEHIND/);
      expect(after.json).toMatchObject({ data: { errors: [] } });
      expect(bardoBin(dir, ["check", "--accept", "--json"]).code).toBe(0);
      expect(bardoBin(dir, ["roll", "1d6", "--reason", "after"]).code).toBe(0);
      expect(
        lines(join(dir, ".bardo/events.jsonl")).map((e) => e.command),
      ).toContain("move");
    },
    60_000 * SLOW,
  );

  it(
    "check --fix names the file and what it lacks in the GM view and nothing of it in a party view, as text too",
    () => {
      const { dir } = stoppedMove("undo");
      const party = bardoBin(dir, ["check", "--fix"]);
      expect(party.code, party.stdout + party.stderr).toBe(0);
      expect(party.stdout).not.toContain("left out its change to");
      expect(party.stdout).not.toMatch(/event \d|would have written/);
    },
    60_000 * SLOW,
  );

  it(
    "check --fix in the GM view says what the stopped command would have written",
    () => {
      const { dir } = stoppedMove("undo");
      const gm = bardoBin(dir, ["check", "--fix", "--gm"]);
      expect(gm.stdout).toMatch(/event 1\)/);
      expect(gm.stdout).toMatch(/would have written: .*at: /);
    },
    60_000 * SLOW,
  );
});

describe("a stopped command's file, in a party view (#213)", () => {
  const twin = (id: string, name: string) => {
    const dir = campaign();
    expect(
      bardoBin(dir, [
        "add",
        "npc",
        name,
        "--id",
        id,
        "--shown-as",
        "a grim figure",
        "--at",
        "lantern-inn",
      ]).code,
    ).toBe(0);
    const stopped = bardoBin(
      dir,
      ["move", id, "--to", "square", "--force", "--reason", "t"],
      { BARDO_TESTING: "1", BARDO_TEST_FAULT: "undo" },
    );
    expect(stopped.code, stopped.stderr).toBe(86);
    const file = join(dir, `npcs/${id}.md`);
    writeFileSync(file, `${readFileSync(file, "utf8")}\nx\n`);
    return dir;
  };
  // check's HAND_EDIT paths are gated on another branch: the lines are left out of the comparison
  const whole = (dir: string, argv: string[]) => {
    const r = bardoBin(dir, argv);
    const json = argv.includes("--json");
    const unhand = (s: string) =>
      json
        ? s
        : s
            .split("\n")
            .filter((l) => !l.includes("HAND_EDIT"))
            .join("\n");
    const parsed = r.json as {
      data?: { warnings?: { code: string }[] };
    } | null;
    if (parsed?.data?.warnings)
      parsed.data.warnings = parsed.data.warnings.filter(
        (w) => w.code !== "HAND_EDIT",
      );
    return {
      code: r.code,
      stdout: json ? JSON.stringify(parsed) : unhand(r.stdout),
      stderr: unhand(r.stderr),
    };
  };
  it.each([
    [["time"]],
    [["time", "--json"]],
    [["check"]],
    [["check", "--json"]],
    [["check", "--accept"]],
    [["check", "--accept", "--json"]],
    [["check", "--fix"]],
    [["check", "--fix", "--json"]],
  ])(
    "bardo %j shows the same whole output for twins that differ in a hidden NPC's id and name",
    (argv) => {
      const a = whole(twin("npc-alpha", "Secret Warden"), argv);
      const b = whole(twin("npc-omega", "Quiet Hermit"), argv);
      expect(a).toEqual(b);
      const all = JSON.stringify(a);
      expect(all).not.toMatch(/npc-alpha|Secret Warden|npcs\//);
    },
    60_000 * SLOW,
  );
});

describe("a log near its read limit (#209)", () => {
  const size = (dir: string, log: string) =>
    readFileSync(join(dir, `.bardo/${log}.jsonl`)).length;
  const cases = [
    { log: "events", margin: 3700, pad: () => undefined },
    {
      log: "dice",
      margin: 200,
      pad: (dir: string) => {
        const file = join(dir, ".bardo/dice.jsonl");
        const first = readFileSync(file, "utf8").split("\n")[0];
        writeFileSync(file, `${`${first}\n`.repeat(60)}`, { flag: "a" });
      },
    },
  ];
  it.each(cases)(
    "refuses a command that would pass the limit of $log, before it writes, and leaves the campaign readable",
    ({ log, margin, pad }) => {
      const dir = campaign();
      expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
      pad(dir);
      const seam = {
        BARDO_TESTING: "1",
        BARDO_LOG_CAP_BYTES: String(size(dir, log) + margin),
      };
      const before = snapshot(dir);
      const bytes = [size(dir, "events"), size(dir, "dice")];
      const r = bardoBin(
        dir,
        log === "events"
          ? ["record", "x".repeat(480), "--json"]
          : ["roll", "1d6", "--reason", "y", "--json"],
        seam,
      );
      expect(r.json, r.stdout).toMatchObject({
        ok: false,
        error: { code: "TOO_LARGE" },
      });
      expect(existsSync(join(dir, ".bardo/pending.json"))).toBe(false);
      expect([size(dir, "events"), size(dir, "dice")]).toEqual(bytes);
      expect(snapshot(dir)).toEqual(before);
      const checked = bardoBin(dir, ["check", "--gm", "--json"], seam);
      expect(checked.json).toMatchObject({ data: { errors: [] } });
      if (log === "dice")
        expect(JSON.stringify(checked.json)).toContain("LOG_NEARLY_FULL");
      expect(bardoBin(dir, ["history", "--json"], seam).code).toBe(0);
      expect(bardoBin(dir, ["undo", "--json"], seam).code).toBe(0);
      expect(bardoBin(dir, ["check", "--json"], seam).json).toMatchObject({
        data: { errors: [] },
      });
    },
    60_000 * SLOW,
  );
});

describe("lock", () => {
  it("steals a lock whose process is gone", () => {
    const dir = campaign();
    const dead = spawnBounded(process.execPath, ["-e", "process.exit(0)"])
      .pid as number;
    expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
    writeFileSync(
      join(dir, ".bardo/lock"),
      JSON.stringify({
        pid: dead,
        host: hostname(),
        ns: PID_NS,
        ts: Date.now(),
        token: "x",
      }),
    );
    const r = bardoBin(dir, ["roll", "1d6", "--reason", "second", "--json"], {
      BARDO_TESTING: "1",
      BARDO_LOCK_WAIT_MS: "2000",
    });
    expect(r.code, r.stdout).toBe(0);
    expect(existsSync(join(dir, ".bardo/lock"))).toBe(false);
  });
  // Review r2 item 1: a live process's lock is never taken over, however old it looks.
  it("never takes over a lock held by a live process on this host, however old", () => {
    const dir = campaign();
    expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
    writeFileSync(
      join(dir, ".bardo/lock"),
      JSON.stringify({
        pid: process.pid,
        host: hostname(),
        ns: PID_NS,
        ts: 0,
        token: "x",
      }),
    );
    const r = bardoBin(dir, ["roll", "1d6", "--reason", "second", "--json"], {
      BARDO_TESTING: "1",
      BARDO_LOCK_WAIT_MS: "300",
    });
    expect(r.json).toMatchObject({
      ok: false,
      error: { code: "LOCK_TIMEOUT" },
    });
    expect(lines(join(dir, ".bardo/dice.jsonl"))).toHaveLength(1);
    expect(existsSync(join(dir, ".bardo/lock"))).toBe(true);
  });
  // A SIGKILLed command's PID can be handed to another process: the lock's start time tells them
  // apart, where Linux (/proc/<pid>/stat, field 22) and macOS (ps -o lstart=) give it.
  const startOf = (pid: number): number | string => {
    if (process.platform === "darwin")
      return execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
        encoding: "utf8",
        env: { ...process.env, LC_ALL: "C", TZ: "UTC0" },
      })
        .trim()
        .replace(/\s+/g, " ");
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]);
  };
  const startsKnown =
    process.platform === "linux" || process.platform === "darwin";
  it.skipIf(!startsKnown)(
    "takes over a lock whose PID now belongs to a later process, and keeps one its process still holds",
    () => {
      const dir = campaign();
      expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
      const lock = (start: number | string) =>
        writeFileSync(
          join(dir, ".bardo/lock"),
          JSON.stringify({
            pid: process.pid,
            host: hostname(),
            ns: PID_NS,
            start,
            ts: Date.now(),
            token: "x",
          }),
        );
      const env = { BARDO_TESTING: "1", BARDO_LOCK_WAIT_MS: "300" };
      lock(startOf(process.pid));
      const held = bardoBin(
        dir,
        ["roll", "1d6", "--reason", "held", "--json"],
        env,
      );
      expect(held.json).toMatchObject({
        ok: false,
        error: { code: "LOCK_TIMEOUT" },
      });
      const was = startOf(process.pid);
      // a start of the other kind (a lock written elsewhere, or by hand) is no mismatch
      lock(typeof was === "number" ? "Thu Jan 1 00:00:00 1970" : was.length);
      const other = bardoBin(
        dir,
        ["roll", "1d6", "--reason", "other", "--json"],
        env,
      );
      expect(other.json).toMatchObject({
        ok: false,
        error: { code: "LOCK_TIMEOUT" },
      });
      lock(typeof was === "number" ? was - 1 : "Thu Jan 1 00:00:00 1970");
      const reused = bardoBin(
        dir,
        ["roll", "1d6", "--reason", "reused", "--json"],
        env,
      );
      expect(reused.code, reused.stdout).toBe(0);
      expect(lines(join(dir, ".bardo/dice.jsonl"))).toHaveLength(2);
      expect(existsSync(join(dir, ".bardo/lock"))).toBe(false);
    },
  );
  it.skipIf(!startsKnown)(
    "records its own start time in the lock it holds",
    async () => {
      const dir = campaign();
      expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
      const ready = join(dir, "..", "ready");
      const release = join(dir, "..", "release");
      const hook = new URL("./fixtures/pause-rm.mjs", import.meta.url).href;
      const a = bardoBinAsync(
        dir,
        ["roll", "1d6", "--reason", "A", "--json"],
        {
          BARDO_PAUSE_TARGET: "/.bardo/lock",
          BARDO_PAUSE_READY: ready,
          BARDO_PAUSE_RELEASE: release,
        },
        ["--import", hook],
      );
      try {
        const until = Date.now() + 20_000;
        while (!existsSync(ready) && Date.now() < until)
          await new Promise((r) => setTimeout(r, 20));
        const held = JSON.parse(readFileSync(join(dir, ".bardo/lock"), "utf8"));
        expect(held.start).toBe(startOf(held.pid));
      } finally {
        writeFileSync(release, "");
      }
      expect((await a).code).toBe(0);
    },
  );
  // The reader itself, on every OS with a ps that prints lstart (Linux's procps does, as macOS).
  const psStarts =
    process.platform !== "win32" &&
    spawnBounded("ps", ["-o", "lstart=", "-p", String(process.pid)]).status ===
      0;
  it.skipIf(!psStarts)(
    "reads a process's start from ps on macOS, and null where it cannot",
    () => {
      const mine = readStart(process.pid, "darwin");
      expect(mine).toMatch(
        /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \d\d:\d\d:\d\d \d{4}$/,
      );
      expect(readStart(process.pid, "darwin")).toBe(mine);
      expect(readStart(1, "darwin")).not.toBe(mine);
      expect(readStart(deadPid(), "darwin")).toBeNull();
      expect(readStart(process.pid, "win32")).toBeNull();
      const path = process.env.PATH;
      process.env.PATH = "";
      try {
        expect(readStart(process.pid, "darwin")).toBeNull();
      } finally {
        process.env.PATH = path;
      }
    },
  );
  it.skipIf(process.platform !== "linux")(
    "reads a process's start from /proc on Linux",
    () => {
      expect(readStart(process.pid, "linux")).toBe(startOf(process.pid));
    },
  );
  // #57: a command stopped between creating the lock and writing its body left an empty lock,
  // which names no process, so every command timed out for 10 minutes. The lock is now made
  // whole in a temp file and linked into place.
  it("a command stopped before its lock is in place leaves no lock: the next takes it at once", () => {
    const dir = campaign();
    expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
    const stopped = bardoBin(dir, ["roll", "1d6", "--reason", "stopped"], {
      BARDO_TESTING: "1",
      BARDO_TEST_FAULT: "lock-temp",
    });
    expect(stopped.code).toBe(86);
    const bardo = join(dir, ".bardo");
    const left = readdirSync(bardo).filter((n) => n.startsWith("lock"));
    expect(left).toHaveLength(1);
    const stale = left[0] as string;
    expect(stale).toMatch(/^lock\.\d+\.[0-9a-f]{8}\.tmp$/);
    expect(JSON.parse(readFileSync(join(bardo, stale), "utf8"))).toMatchObject({
      host: hostname(),
      token: expect.any(String),
    });
    // A temp file a minute old is left over; a younger one may be a waiting command's, on
    // this host or another, and is kept.
    const minuteAgo = (Date.now() - 61_000) / 1000;
    utimesSync(join(bardo, stale), minuteAgo, minuteAgo);
    const waiting = `lock.${deadPid()}.0123abcd.tmp`;
    writeFileSync(join(bardo, waiting), "{}");
    const next = bardoBin(dir, ["roll", "1d6", "--reason", "next", "--json"], {
      BARDO_TESTING: "1",
      BARDO_LOCK_WAIT_MS: "300",
    });
    expect(next.code, next.stdout).toBe(0);
    expect(lines(join(bardo, "dice.jsonl"))).toHaveLength(2);
    expect(readdirSync(bardo).filter((n) => n.startsWith("lock"))).toEqual([
      waiting,
    ]);
  });
  // Windows answers EPERM, not ENOENT, for a lock another command is deleting: that was read as
  // a link leading outside, and the command refused with BAD_FILE (CI on main, run 47246691166)
  const eperm = new URL("./fixtures/realpath-eperm.mjs", import.meta.url).href;
  it.each(["realpath", "stat", "open"])(
    "takes the lock when %s of the lock file fails because it is being deleted",
    async (call) => {
      const dir = campaign();
      const r = await bardoBinAsync(
        dir,
        ["roll", "1d6", "--reason", "pending delete", "--json"],
        {
          BARDO_EPERM_TARGET: "/.bardo/lock",
          BARDO_EPERM_CALLS: call,
          BARDO_EPERM_TIMES: "3",
        },
        ["--import", eperm],
      );
      expect(r.code, r.stdout + r.stderr).toBe(0);
      expect(lines(join(dir, ".bardo/dice.jsonl"))).toHaveLength(1);
    },
  );
  // The lock is linked into place: a link to a lock being deleted is retried, and a file system
  // that refuses hard links (FAT) gets the lock opened and written, as before.
  it.each([
    ["is being deleted", "3"],
    ["is refused by the file system", undefined],
  ])("takes the lock when linking it %s", async (_, times) => {
    const dir = campaign();
    const r = await bardoBinAsync(
      dir,
      ["roll", "1d6", "--reason", "no link", "--json"],
      {
        BARDO_EPERM_TARGET: "/lock",
        BARDO_EPERM_CALLS: "link",
        ...(times === undefined ? {} : { BARDO_EPERM_TIMES: times }),
      },
      ["--import", eperm],
    );
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(lines(join(dir, ".bardo/dice.jsonl"))).toHaveLength(1);
    expect(
      readdirSync(join(dir, ".bardo")).filter((n) => n.startsWith("lock")),
    ).toEqual([]);
  });
  it.skipIf(process.platform === "win32")(
    "stops with BAD_FILE once the retries end when the lock keeps failing with EPERM, writing nothing through it",
    async () => {
      const dir = campaign();
      const out = join(dir, "..", "outside-lock");
      writeFileSync(out, "");
      mkdirSync(join(dir, ".bardo"), { recursive: true });
      symlinkSync(out, join(dir, ".bardo/lock"));
      const r = await bardoBinAsync(
        dir,
        ["roll", "1d6", "--reason", "linked", "--json"],
        { BARDO_EPERM_TARGET: "/.bardo/lock" },
        ["--import", eperm],
      );
      expect(r.json).toMatchObject({ ok: false, error: { code: "BAD_FILE" } });
      expect(readFileSync(out, "utf8")).toBe("");
    },
  );
  it("takes over another host's lock only after 10 minutes, with a warning", () => {
    const dir = campaign();
    expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
    const lock = (ts: number) =>
      writeFileSync(
        join(dir, ".bardo/lock"),
        JSON.stringify({ pid: 1, host: "elsewhere.invalid", ts, token: "x" }),
      );
    const env = { BARDO_TESTING: "1", BARDO_LOCK_WAIT_MS: "300" };
    lock(Date.now() - 9 * 60_000);
    const young = bardoBin(
      dir,
      ["roll", "1d6", "--reason", "b", "--json"],
      env,
    );
    expect(young.json).toMatchObject({ error: { code: "LOCK_TIMEOUT" } });
    lock(Date.now() - 11 * 60_000);
    const old = bardoBin(dir, ["roll", "1d6", "--reason", "c", "--json"], env);
    expect(old.code, old.stdout).toBe(0);
    expect(old.json).toMatchObject({
      ok: true,
      warnings: [{ code: "LOCK_TAKEN_OVER" }],
    });
    expect(existsSync(join(dir, ".bardo/lock"))).toBe(false);
  });
  it("takes over a lock it cannot read only after 10 minutes, with a warning", () => {
    const dir = campaign();
    expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
    const path = join(dir, ".bardo/lock");
    const env = { BARDO_TESTING: "1", BARDO_LOCK_WAIT_MS: "300" };
    writeFileSync(path, "{half");
    utimesSync(
      path,
      new Date(Date.now() - 60_000),
      new Date(Date.now() - 60_000),
    );
    const young = bardoBin(
      dir,
      ["roll", "1d6", "--reason", "b", "--json"],
      env,
    );
    expect(young.json).toMatchObject({ error: { code: "LOCK_TIMEOUT" } });
    const old = new Date(Date.now() - 11 * 60_000);
    utimesSync(path, old, old);
    const r = bardoBin(dir, ["roll", "1d6", "--reason", "c", "--json"], env);
    expect(r.code, r.stdout).toBe(0);
    expect(r.json).toMatchObject({ warnings: [{ code: "LOCK_TAKEN_OVER" }] });
  });
  // The review's reproduction: writer A is paused just before it renames a knowledge file into
  // place, after its last ownership check. Its lock looks ancient. Writer B must not take the
  // lock over, so A's write cannot land on top of B's.
  it(
    "a writer paused before a rename keeps its lock: B times out and nothing is lost",
    async () => {
      const dir = campaign();
      const sync = join(dir, "..");
      const ready = join(sync, "ready");
      const release = join(sync, "release");
      // a URL: node --import reads a Windows path (D:\...) as a URL with scheme d:
      const hook = new URL("./fixtures/pause-rename.mjs", import.meta.url).href;
      const a = bardoBinAsync(
        dir,
        ["record", "RACE_A", "--json"],
        {
          BARDO_PAUSE_TARGET: "/knowledge/wren.md",
          BARDO_PAUSE_READY: ready,
          BARDO_PAUSE_RELEASE: release,
        },
        ["--import", hook],
      );
      try {
        const until = Date.now() + 20_000;
        while (!existsSync(ready)) {
          if (Date.now() > until) throw new Error("A never paused");
          await new Promise((r) => setTimeout(r, 10));
        }
        const lock = join(dir, ".bardo/lock");
        writeFileSync(
          lock,
          JSON.stringify({ ...JSON.parse(readFileSync(lock, "utf8")), ts: 0 }),
        );
        const b = await bardoBinAsync(dir, ["record", "RACE_B", "--json"], {
          BARDO_TESTING: "1",
          BARDO_LOCK_WAIT_MS: "500",
        });
        expect(b.json, b.stdout + b.stderr).toMatchObject({
          ok: false,
          error: { code: "LOCK_TIMEOUT" },
        });
      } finally {
        writeFileSync(release, "go");
      }
      const ra = await a;
      expect(ra.code, ra.stdout + ra.stderr).toBe(0);
      expect(readFileSync(join(dir, "knowledge/wren.md"), "utf8")).toContain(
        "RACE_A",
      );
      for (const f of ["wren", "tamsin"])
        expect(
          readFileSync(join(dir, `knowledge/${f}.md`), "utf8"),
        ).not.toContain("RACE_B");
      expect(lines(join(dir, ".bardo/events.jsonl"))).toHaveLength(1);
      const check = bardoBin(dir, ["check", "--json"]);
      expect(check.json).toMatchObject({
        ok: true,
        data: { errors: [], warnings: [] },
      });
    },
    60_000 * SLOW,
  );
  // Review r3 F1: A takes over a dead process's lock and pauses just before removing it. Its
  // takeover guard looks ancient. B must not clear a live taker's guard: if it did, B would take
  // the lock, and A, resuming on its earlier decision, would remove B's live lock.
  it(
    "never clears a live taker's guard, however old: B times out and nothing is lost",
    async () => {
      const dir = campaign();
      const sync = join(dir, "..");
      const ready = join(sync, "ready");
      const release = join(sync, "release");
      const bardo = join(dir, ".bardo");
      mkdirSync(bardo, { recursive: true });
      writeFileSync(
        join(bardo, "lock"),
        JSON.stringify({
          pid: deadPid(),
          host: hostname(),
          ns: PID_NS,
          ts: 0,
          token: "dead",
        }),
      );
      // a URL: node --import reads a Windows path (D:\...) as a URL with scheme d:
      const hook = new URL("./fixtures/pause-rm.mjs", import.meta.url).href;
      const a = bardoBinAsync(
        dir,
        ["roll", "1d6", "--reason", "A", "--json"],
        {
          BARDO_PAUSE_TARGET: "/.bardo/lock",
          BARDO_PAUSE_READY: ready,
          BARDO_PAUSE_RELEASE: release,
        },
        ["--import", hook],
      );
      try {
        const until = Date.now() + 20_000;
        while (!existsSync(ready)) {
          if (Date.now() > until) throw new Error("A never paused");
          await new Promise((r) => setTimeout(r, 10));
        }
        // Age every takeover guard by an hour, in its file time and in its recorded time.
        const old = new Date(Date.now() - 60 * 60_000);
        const guards = readdirSync(bardo).filter((n) =>
          n.startsWith("lock.steal"),
        );
        expect(guards.length).toBeGreaterThan(0);
        for (const g of guards) {
          const path = join(bardo, g);
          try {
            const o = JSON.parse(readFileSync(path, "utf8"));
            writeFileSync(path, JSON.stringify({ ...o, ts: 0 }));
          } catch {}
          utimesSync(path, old, old);
        }
        const b = await bardoBinAsync(dir, ["record", "GUARD_B", "--json"], {
          BARDO_TESTING: "1",
          BARDO_LOCK_WAIT_MS: "800",
        });
        expect(b.json, b.stdout + b.stderr).toMatchObject({
          ok: false,
          error: { code: "LOCK_TIMEOUT" },
        });
      } finally {
        writeFileSync(release, "go");
      }
      const ra = await a;
      expect(ra.code, ra.stdout + ra.stderr).toBe(0);
      const c = bardoBin(dir, ["record", "GUARD_C", "--json"]);
      expect(c.code, c.stdout + c.stderr).toBe(0);
      for (const f of ["wren", "tamsin"]) {
        const text = readFileSync(join(dir, `knowledge/${f}.md`), "utf8");
        expect(text).toContain("GUARD_C");
        expect(text).not.toContain("GUARD_B");
      }
      expect(lines(join(bardo, "events.jsonl")).map((e) => e.command)).toEqual([
        "roll",
        "record",
      ]);
      expect(readdirSync(bardo).filter((n) => n.startsWith("lock"))).toEqual(
        [],
      );
      expect(bardoBin(dir, ["check", "--json"]).json).toMatchObject({
        ok: true,
        data: { errors: [], warnings: [] },
      });
    },
    60_000 * SLOW,
  );
  it("clears a takeover guard whose process is gone, then takes the abandoned lock", () => {
    const dir = campaign();
    const bardo = join(dir, ".bardo");
    mkdirSync(bardo, { recursive: true });
    const lock = JSON.stringify({
      pid: deadPid(),
      host: hostname(),
      ns: PID_NS,
      ts: 0,
      token: "dead",
    });
    writeFileSync(join(bardo, "lock"), lock);
    const guard = (body: object) =>
      writeFileSync(
        join(bardo, `lock.steal-${sha256(lock).slice(0, 16)}`),
        JSON.stringify(body),
      );
    // the dead guard is cleared in one pass and the lock taken in the next, so both must fit in
    // the wait, and on a slow Windows runner they did not fit in 300 ms (CI run 46951897365)
    const env = { BARDO_TESTING: "1", BARDO_LOCK_WAIT_MS: String(300 * SLOW) };
    guard({
      pid: process.pid,
      host: hostname(),
      ns: PID_NS,
      ts: 0,
      token: "live",
    });
    const held = bardoBin(dir, ["roll", "1d6", "--reason", "b", "--json"], env);
    expect(held.json).toMatchObject({ error: { code: "LOCK_TIMEOUT" } });
    guard({
      pid: deadPid(),
      host: hostname(),
      ns: PID_NS,
      ts: 0,
      token: "gone",
    });
    const r = bardoBin(dir, ["roll", "1d6", "--reason", "c", "--json"], env);
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(readdirSync(bardo).filter((n) => n.startsWith("lock"))).toEqual([]);
  });
  it.skipIf(!bwrapRuns)(
    "a bardo in another PID namespace never takes a live lock from this one",
    () => {
      const dir = campaign();
      expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
      writeFileSync(
        join(dir, ".bardo/lock"),
        JSON.stringify({
          pid: process.pid,
          host: hostname(),
          ns: PID_NS,
          ts: Date.now(),
          token: "x",
        }),
      );
      const r = spawnBounded(
        "bwrap",
        [
          ...BWRAP,
          process.execPath,
          ENTRY,
          "--campaign",
          dir,
          "roll",
          "1d6",
          "--reason",
          "second",
          "--json",
        ],
        {
          env: {
            ...process.env,
            BARDO_TESTING: "1",
            BARDO_LOCK_WAIT_MS: "300",
          },
        },
      );
      expect(JSON.parse(r.stdout), r.stderr).toMatchObject({
        ok: false,
        error: { code: "LOCK_TIMEOUT" },
      });
      expect(lines(join(dir, ".bardo/dice.jsonl"))).toHaveLength(1);
      expect(existsSync(join(dir, ".bardo/lock"))).toBe(true);
    },
  );
  it("treats a lock from another PID namespace on this host as another computer's", () => {
    const dir = campaign();
    expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
    const lock = (ts: number) =>
      writeFileSync(
        join(dir, ".bardo/lock"),
        JSON.stringify({
          pid: deadPid(),
          host: hostname(),
          ns: "pid:[1]",
          ts,
          token: "x",
        }),
      );
    const env = { BARDO_TESTING: "1", BARDO_LOCK_WAIT_MS: "300" };
    lock(Date.now());
    const held = bardoBin(dir, ["roll", "1d6", "--reason", "b", "--json"], env);
    expect(held.json).toMatchObject({ error: { code: "LOCK_TIMEOUT" } });
    lock(Date.now() - 11 * 60_000);
    const r = bardoBin(dir, ["roll", "1d6", "--reason", "c", "--json"], env);
    expect(r.json).toMatchObject({
      ok: true,
      warnings: [{ code: "LOCK_TAKEN_OVER" }],
    });
  });
  it("waits for a live lock, then gives up with LOCK_TIMEOUT", () => {
    const dir = campaign();
    expect(bardoBin(dir, ["roll", "1d6", "--reason", "first"]).code).toBe(0);
    writeFileSync(
      join(dir, ".bardo/lock"),
      JSON.stringify({
        pid: process.pid,
        host: hostname(),
        ns: PID_NS,
        ts: Date.now(),
        token: "x",
      }),
    );
    const r = bardoBin(dir, ["roll", "1d6", "--reason", "second", "--json"], {
      BARDO_TESTING: "1",
      BARDO_LOCK_WAIT_MS: "300",
    });
    expect(r.code).toBe(3);
    expect(r.json).toMatchObject({
      ok: false,
      error: { code: "LOCK_TIMEOUT" },
    });
    expect(lines(join(dir, ".bardo/dice.jsonl"))).toHaveLength(1);
  });
  // Supervisor item 12: the test seams do nothing unless BARDO_TESTING=1 is set as well.
  it(
    "ignores BARDO_TEST_FAULT and BARDO_LOCK_WAIT_MS without BARDO_TESTING=1",
    () => {
      const dir = campaign();
      const withSeam = bardoBin(dir, ["time", "--json"], {
        BARDO_TESTING: "1",
        BARDO_TEST_FAULT: "render",
      });
      expect(withSeam.json).toMatchObject({
        ok: false,
        error: { code: "INTERNAL" },
      });
      for (const testing of ["", "0", "true"]) {
        const r = bardoBin(dir, ["time", "--json"], {
          BARDO_TESTING: testing,
          BARDO_TEST_FAULT: "render",
        });
        expect(r.code, `BARDO_TESTING=${testing}: ${r.stdout}${r.stderr}`).toBe(
          0,
        );
        expect(r.json).toMatchObject({ ok: true });
      }
      const r = bardoBin(dir, ["roll", "1d6", "--reason", "plain", "--json"], {
        BARDO_TESTING: "",
        BARDO_TEST_FAULT: "journal",
      });
      expect(r.code, r.stdout + r.stderr).toBe(0);
      expect(existsSync(join(dir, ".bardo/pending.json"))).toBe(false);
      writeFileSync(
        join(dir, ".bardo/lock"),
        JSON.stringify({
          pid: process.pid,
          host: hostname(),
          ns: PID_NS,
          ts: Date.now(),
          token: "x",
        }),
      );
      const started = Date.now();
      const w = bardoBin(dir, ["roll", "1d6", "--reason", "waits", "--json"], {
        BARDO_TESTING: "",
        BARDO_LOCK_WAIT_MS: "50",
      });
      expect(w.json).toMatchObject({ error: { code: "LOCK_TIMEOUT" } });
      expect(Date.now() - started).toBeGreaterThan(4000); // the full 5 s wait
    },
    20_000 * SLOW,
  );
});
