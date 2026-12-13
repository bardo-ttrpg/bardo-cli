// Search counts words, never the hash of an id Bardo made: twins whose made ids differ (an
// unseen event moves the number a hash is made from) read alike in party search, text and --json.

import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

// a thread's id is `th` and twelve hex digits; the hash of one twin begins `e`, so `th` and it read `the`
const twin = async (hash: string) => {
  const dir = copyExample();
  made.push(dir);
  for (const args of [
    ["record", `New thread th${hash}: Mira owes the miller a favour.`],
    ["record", "The weather turns: the weather is clear."],
  ])
    expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);
  return dir;
};
const ids = (t: string) => t.replace(/\bth[0-9a-f]{12}\b/g, "th#");

describe("party search reads alike whatever the made ids hash to", () => {
  it("in text and in --json", async () => {
    const [a, b] = [await twin("e1b2c3d4e5f6"), await twin("01b2c3d4e5f6")];
    for (const args of [
      ["search", "the", "--limit", "50"],
      ["search", "the", "--limit", "50", "--json"],
      ["search", "th", "--for", "wren"],
    ]) {
      const [ra, rb] = [await bardoIn(a, ...args), await bardoIn(b, ...args)];
      expect(ra.code, args.join(" ")).toBe(0);
      expect(ids(ra.stdout), args.join(" ")).toEqual(ids(rb.stdout));
    }
  });
});
