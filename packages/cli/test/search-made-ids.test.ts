// Search counts words, never the hash of an id Bardo made, and still finds an id that is looked for.
// Twins whose made ids hash differently read alike in party search, text and --json. The pinned
// unseen-detail example (noninterference/play.ts) covers a hash that differs because an unseen
// event moved the number it is made from.

import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

const campaign = async () => {
  const dir = copyExample();
  made.push(dir);
  return dir;
};
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, args.join(" ")).toBe(0);
  return r;
};

// each twin records ids of its own: the hash of one begins `e`, so `th` and it read as `the`
const twin = async (hash: string) => {
  const dir = await campaign();
  await ok(
    dir,
    "record",
    `New thread th${hash}: Mira owes the miller a favour. Quest q${hash} and clue cl${hash}.`,
  );
  await ok(dir, "record", "The weather turns: the weather is clear.");
  return dir;
};
const ids = (t: string) => t.replace(/\b(th|q|cl)[0-9a-f]{12}\b/g, "$1#");

describe("party search reads alike whatever the made ids hash to", () => {
  it("in text and in --json", async () => {
    const [a, b] = [await twin("e1b2c3d4e5f6"), await twin("01b2c3d4e5f6")];
    for (const args of [
      ["search", "the", "--limit", "50"],
      ["search", "the", "--limit", "50", "--json"],
      ["search", "th", "--for", "wren"],
      ["search", "cl"],
      ["search", "q", "--json"],
    ]) {
      const [ra, rb] = [await bardoIn(a, ...args), await bardoIn(b, ...args)];
      expect(ra.code, args.join(" ")).toBe(0);
      expect(ids(ra.stdout), args.join(" ")).toEqual(ids(rb.stdout));
    }
  });
});

describe("search finds an id that is looked for, whole or by its start", () => {
  const hits = async (dir: string, ...args: string[]) =>
    (
      JSON.parse((await ok(dir, "search", ...args, "--json")).stdout) as {
        data: {
          searchHits: { kind: string; id?: string; hitSnippet: string }[];
        };
      }
    ).data.searchHits;

  it("for a quest, a thread and a clue as the GM, and a quest and a thread as the party", async () => {
    const dir = await campaign();
    const made = {
      quest: /\bq[0-9a-f]{12}\b/.exec(
        (
          await ok(
            dir,
            "quest",
            "add",
            "Side errand",
            "--kind",
            "side",
            "--goal",
            "Fetch the cart",
          )
        ).stdout,
      )?.[0],
      thread: /\bth[0-9a-f]{12}\b/.exec(
        (await ok(dir, "thread", "add", "Mira owes a favour")).stdout,
      )?.[0],
      clue: /\bcl[0-9a-f]{12}\b/.exec(
        (await ok(dir, "clue", "add", "A muddy boot print")).stdout,
      )?.[0],
    };
    for (const [kind, id] of Object.entries(made)) {
      expect(id, kind).toBeDefined();
      for (const q of [id ?? "", (id ?? "").slice(0, 6)])
        for (const who of kind === "clue" ? [["--gm"]] : [["--gm"], []]) {
          const found = await hits(dir, q, ...who);
          const event = found.find(
            (h) => h.kind === "history" && h.hitSnippet.includes(id ?? ""),
          );
          expect(event, `${kind} ${q} ${who.join("")}`).toBeDefined();
        }
    }
  });
});
