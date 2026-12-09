// #96: the brief's "Since the session began", search's history hits and `bardo thing`'s history
// number the events a player view saw by its own count, so a GM-only event between two of them
// leaves no gap and no `ev-` carries a campaign number. The GM keeps the campaign's.

import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

// two campaigns that differ only in a GM-only roll between the second and third event
const twins = async () => {
  const play = async (hidden: boolean) => {
    const dir = copyExample();
    made.push(dir);
    const ok = async (...args: string[]) =>
      expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);
    await ok("add", "thing", "Lamp", "--id", "lamp", "--at", "wren");
    await ok("record", "Oda checks the mule.");
    if (hidden) await ok("roll", "1d20", "--gm", "--reason", "ambush");
    await ok("give", "lamp", "--to", "tamsin");
    await ok("record", "Pell counts coins.");
    return dir;
  };
  return [await play(false), await play(true)] as const;
};

describe("a player view's brief, search and thing number events by its own count (issue #96)", () => {
  it(
    "a GM-only roll moves no event number in brief, search or thing",
    async () => {
      const [a, b] = await twins();
      for (const args of [
        ["brief"],
        ["brief", "--for", "wren"],
        ["search", "coins"],
        ["search", "mule", "--for", "wren"],
        ["thing", "lamp"],
      ]) {
        const ra = await bardoIn(a, ...args);
        const rb = await bardoIn(b, ...args);
        expect(ra.code, args.join(" ")).toBe(0);
        // a claim's id is salted per campaign (#68), so only the event numbers are compared
        const bare = (t: string) => t.replace(/k_[0-9a-f]{24}/g, "k_");
        expect(bare(rb.stdout), args.join(" ")).toEqual(bare(ra.stdout));
      }
      // the numbers are the view's own: 1, 2... never the campaign's
      const brief = (await bardoIn(b, "brief")).stdout;
      expect(brief).toMatch(/- ev-1 record: Oda checks the mule\./);
      expect(brief).toMatch(/- ev-3 record: Pell counts coins\./);
      expect((await bardoIn(b, "search", "coins")).stdout).toContain(
        "history ev-3:",
      );
      // the GM keeps the campaign's numbers, hidden roll included
      const gm = (await bardoIn(b, "brief", "--gm")).stdout;
      expect(gm).toMatch(/- ev-5 record: Pell counts coins\./);
      // and so does the GM's look at one character's view
      const gmAs = (await bardoIn(b, "brief", "--gm", "--for", "wren")).stdout;
      expect(gmAs).toMatch(/- ev-5 record: Pell counts coins\./);
      expect((await bardoIn(b, "thing", "lamp", "--gm")).stdout).toMatch(
        /ev-4 give/,
      );
    },
    60_000 * SLOW,
  );
});
