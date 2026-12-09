// #96: the replies and lines that named a campaign event number to a player (undo's reply and
// its line in history and search, `Recorded (event N).`) give the party the same bytes in two
// campaigns that differ only in a GM-only event; the GM's keep the campaign's numbers.

import { appendFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

const ok = async (dir: string, ...args: string[]) =>
  expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);

// A: record, record. B: record, a GM-only roll, record. Undo is the last command in both.
const twins = async (then: (dir: string) => Promise<void> = async () => {}) => {
  const play = async (hidden: boolean) => {
    const dir = copyExample();
    made.push(dir);
    await ok(dir, "record", "Oda checks the mule.");
    if (hidden) await ok(dir, "roll", "1d20", "--gm", "--reason", "ambush");
    await ok(dir, "record", "Pell counts coins.");
    await then(dir);
    return dir;
  };
  return [await play(false), await play(true)] as const;
};

describe("replies name events by the view's count (issue #96)", () => {
  it(
    "undo's reply and its line in history and search shift with no hidden event",
    async () => {
      const [a, b] = await twins();
      const ua = await bardoIn(a, "undo", "--json");
      const ub = await bardoIn(b, "undo", "--json");
      expect(ua.code).toBe(0);
      const undid = (r: typeof ua) =>
        (r.json as unknown as { data: { undid: number } }).data.undid;
      expect(undid(ub)).toBe(undid(ua));
      expect(undid(ub)).toBe(2);
      // the whole reply but its revision (a later step of #96) reads alike: no campaign number
      const data = (r: typeof ua) =>
        (r.json as unknown as { data: unknown }).data;
      expect(data(ub)).toEqual(data(ua));
      for (const args of [["history"], ["search", "coins"]]) {
        const ra = await bardoIn(a, ...args);
        const rb = await bardoIn(b, ...args);
        expect(rb.stdout, args.join(" ")).toEqual(ra.stdout);
      }
      expect((await bardoIn(b, "history")).stdout).toContain(
        "Undid event 2: Pell counts coins.",
      );
      // the GM's history keeps the campaign's number
      expect((await bardoIn(b, "history", "--gm")).stdout).toContain(
        "Undid event 3: Pell counts coins.",
      );
    },
    60_000 * SLOW,
  );
  it(
    "undo's text reply is the same in both, and names no hidden event",
    async () => {
      const [a, b] = await twins(async (dir) => {
        await ok(dir, "roll", "1d20", "--gm", "--reason", "x");
      });
      const ra = await bardoIn(a, "undo");
      const rb = await bardoIn(b, "undo");
      expect(rb.stdout).toEqual(ra.stdout);
      expect(rb.stdout).toMatch(/^Undid the latest event\.\n$/);
      expect(rb.stdout).not.toContain("hidden from the party");
    },
    60_000 * SLOW,
  );
  it(
    "a seen undo's text reply carries the view's number",
    async () => {
      const [a, b] = await twins();
      const ra = await bardoIn(a, "undo");
      const rb = await bardoIn(b, "undo");
      expect(rb.stdout).toEqual(ra.stdout);
      expect(rb.stdout).toMatch(
        /^Undid event 2 \(record: Pell counts coins\.\)/,
      );
    },
    60_000 * SLOW,
  );
  it(
    "output that fails after a commit says Recorded, with no event number, to the party",
    async () => {
      const [a, b] = await twins((dir) =>
        ok(dir, "fight", "start", "wren", "hollis"),
      );
      const run = async (dir: string, ...args: string[]) => {
        const saved = [process.env.BARDO_TESTING, process.env.BARDO_TEST_FAULT];
        process.env.BARDO_TESTING = "1";
        process.env.BARDO_TEST_FAULT = "render";
        try {
          return await bardoIn(dir, ...args);
        } finally {
          for (const [i, k] of [
            "BARDO_TESTING",
            "BARDO_TEST_FAULT",
          ].entries()) {
            const v = saved[i];
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
          }
        }
      };
      const ra = await run(a, "fight", "turn");
      const rb = await run(b, "fight", "turn");
      expect(ra.stdout).toMatch(
        /^Recorded\.\nwarning OUTPUT_FAILED: The change was recorded, but/,
      );
      expect(ra.stdout).not.toMatch(/event \d/);
      expect(rb.stdout).toEqual(ra.stdout);
      const gm = await run(b, "fight", "turn", "--gm-reply");
      expect(gm.stdout).toMatch(/^Recorded \(event \d+\)\./);
    },
    60_000 * SLOW,
  );
  it(
    "a refused undo names no campaign event number",
    async () => {
      const [a, b] = await twins(async (dir) => {
        const sessions = join(dir, "sessions");
        for (const f of readdirSync(sessions))
          appendFileSync(join(sessions, f), "\nedited by hand\n");
      });
      const ra = await bardoIn(a, "undo");
      const rb = await bardoIn(b, "undo");
      expect(ra.code).not.toBe(0);
      expect(rb.stderr).toContain("Changed since the latest event");
      expect(rb.stderr).toEqual(ra.stderr);
    },
    60_000 * SLOW,
  );
});
