// #96: the session draft gave a player campaign event numbers. Two campaigns that differ only
// in a GM-only roll, before the session starts and inside it, give the party the same draft,
// text and --json (but its revision, a separate decision); the GM's draft keeps the campaign's.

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

const hide = (dir: string) =>
  ok(dir, "roll", "1d20", "--gm", "--reason", "ambush");

const play = async (hidden: boolean) => {
  const dir = copyExample();
  made.push(dir);
  await ok(dir, "record", "Oda checks the mule.");
  if (hidden) await hide(dir);
  await ok(dir, "session", "start", "--title", "Night");
  await ok(dir, "record", "Pell counts coins.");
  if (hidden) await hide(dir);
  await ok(dir, "record", "Oda hums.");
  return dir;
};

const withoutRevision = (json: unknown) => {
  const { revision: _r, ...rest } = json as Record<string, unknown>;
  return rest;
};

describe("the session draft numbers events by the view's count (issue #96)", () => {
  it(
    "a player's draft is the same whole, text and json, with a hidden event before and inside",
    async () => {
      const a = await play(false);
      const b = await play(true);
      const [ta, tb] = [
        await bardoIn(a, "session", "draft"),
        await bardoIn(b, "session", "draft"),
      ];
      expect(ta.code).toBe(0);
      expect(tb.stdout).toEqual(ta.stdout);
      const [ja, jb] = [
        await bardoIn(a, "session", "draft", "--json"),
        await bardoIn(b, "session", "draft", "--json"),
      ];
      expect(withoutRevision(jb.json)).toEqual(withoutRevision(ja.json));
      const text = (await bardoIn(b, "session", "draft")).stdout;
      expect(text).toContain("events after event 2.");
      expect(text).toContain("3 record: Pell counts coins.");
      expect(text).toContain("4 record: Oda hums.");
    },
    90_000 * SLOW,
  );
  it(
    "a draft after the session ended counts from the last event the view saw",
    async () => {
      const a = await play(false);
      const b = await play(true);
      const end = ["session", "end", "--recap", "Oda and Pell did chores."];
      const ea = await bardoIn(a, ...end, "--json");
      const eb = await bardoIn(b, ...end, "--json");
      expect(withoutRevision(eb.json)).toEqual(withoutRevision(ea.json));
      for (const d of [a, b]) await ok(d, "record", "Pell sleeps.");
      const ra = await bardoIn(a, "session", "draft", "--json");
      const rb = await bardoIn(b, "session", "draft", "--json");
      expect(withoutRevision(rb.json)).toEqual(withoutRevision(ra.json));
      expect((await bardoIn(b, "session", "draft")).stdout).toEqual(
        (await bardoIn(a, "session", "draft")).stdout,
      );
      // session start's own reply names no campaign event either
      const args = ["session", "start", "--title", "Two", "--json"] as const;
      const sa = await bardoIn(a, ...args);
      const sb = await bardoIn(b, ...args);
      expect(withoutRevision(sb.json)).toEqual(withoutRevision(sa.json));
    },
    90_000 * SLOW,
  );
  it(
    "the GM's draft keeps the campaign's numbers",
    async () => {
      const b = await play(true);
      const gm = (await bardoIn(b, "session", "draft", "--gm")).stdout;
      expect(gm).toContain("events after event 3.");
      expect(gm).toContain("4 record: Pell counts coins.");
      expect(gm).toContain("6 record: Oda hums.");
    },
    90_000 * SLOW,
  );
});
