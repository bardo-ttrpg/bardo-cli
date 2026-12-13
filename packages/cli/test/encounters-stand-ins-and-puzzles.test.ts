// A public puzzle at a place comes before the party when one of them arrives.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const campaign = () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  return dir;
};
describe("one presence rule for puzzles", () => {
  it("hints written where nobody stands reach no reply; an answer from afar is refused", async () => {
    const dir = campaign();
    await ok(dir, "module", "on", "puzzles");
    await ok(
      dir,
      "puzzle",
      "add",
      "well",
      "The well lock asks for a metal",
      "--solution",
      "rust",
      "--at",
      "ford",
    );
    await ok(dir, "puzzle", "hint", "add", "well", "It is red");
    const far = await bardoIn(
      dir,
      "puzzle",
      "attempt",
      "well",
      "iron",
      "--by",
      "wren",
      "--json",
    );
    expect((far.json?.error as { code?: string } | undefined)?.code).toBe(
      "NOT_TOGETHER",
    );
    await ok(dir, "travel", "wren", "--to", "ford");
    const here = await ok(
      dir,
      "puzzle",
      "attempt",
      "well",
      "iron",
      "--by",
      "wren",
      "--json",
    );
    expect(here.json?.data).toMatchObject({
      puzzleHints: ["It is red"],
      puzzleAttempts: 1,
    });
    // Tamsin, at the inn, perceived none of it
    expect(
      (await ok(dir, "puzzle", "--as", "tamsin", "--json")).json?.data,
    ).toEqual({ puzzleList: [] });
  });
  it("one who joins the party where the puzzle is comes upon all of it at its next event", async () => {
    const dir = campaign();
    await ok(dir, "module", "on", "puzzles");
    await ok(
      dir,
      "puzzle",
      "add",
      "well",
      "The well lock asks for a metal",
      "--solution",
      "rust",
      "--at",
      "ford",
    );
    await ok(dir, "puzzle", "hint", "add", "well", "It is red");
    await ok(dir, "add", "character", "Pip", "--at", "ford");
    const r = await ok(
      dir,
      "puzzle",
      "hint",
      "add",
      "well",
      "It flakes",
      "--json",
    );
    expect(r.json?.data).toMatchObject({
      puzzleHints: ["It is red", "It flakes"],
    });
    expect(
      (await ok(dir, "puzzle", "--as", "pip", "--json")).json?.data,
    ).toMatchObject({
      puzzleList: [
        { puzzleId: "well", puzzleHints: ["It is red", "It flakes"] },
      ],
    });
  });
  it("the party's reply to an arrival names the puzzle there", async () => {
    const dir = campaign();
    await ok(dir, "module", "on", "puzzles");
    await ok(
      dir,
      "puzzle",
      "add",
      "well",
      "The well lock asks for a metal",
      "--solution",
      "rust",
      "--at",
      "ford",
    );
    const t = await ok(dir, "travel", "wren", "tamsin", "--to", "ford");
    expect(t.stdout).toContain(
      "A puzzle here (well): The well lock asks for a metal",
    );
  });
  it("reveal --at refuses a place other than the puzzle's", async () => {
    const dir = campaign();
    await ok(dir, "module", "on", "puzzles");
    await ok(
      dir,
      "puzzle",
      "add",
      "vault",
      "A vault door.",
      "--solution",
      "nine",
      "--gm",
      "--at",
      "ford",
    );
    const r = await bardoIn(
      dir,
      "puzzle",
      "reveal",
      "vault",
      "--at",
      "lantern-inn",
      "--json",
    );
    expect((r.json?.error as { code?: string } | undefined)?.code).toBe(
      "USAGE",
    );
    const n = await bardoIn(dir, "puzzle", "reveal", "vault", "--json");
    expect(JSON.stringify(n.json)).toContain("comes before nobody by itself");
  });
});

describe("a public puzzle at a place comes before the party when one of them arrives", () => {
  it("added where nobody stands, it is the party's once they get there, and list and show agree with history", async () => {
    const dir = campaign();
    await ok(dir, "module", "on", "puzzles");
    const add = await ok(
      dir,
      "puzzle",
      "add",
      "well",
      "The well lock asks for a metal",
      "--solution",
      "rust",
      "--at",
      "ford",
      "--json",
    );
    // nobody saw it: the reply says so, as a far change's does
    expect(JSON.stringify(add.json)).not.toContain("well lock");
    expect((await ok(dir, "puzzle", "--json")).json?.data).toEqual({
      puzzleList: [],
    });
    await ok(dir, "travel", "wren", "tamsin", "--to", "ford");
    const list = await ok(dir, "puzzle", "--json");
    expect(list.json?.data).toMatchObject({
      puzzleList: [
        { puzzleId: "well", puzzleText: "The well lock asks for a metal" },
      ],
    });
    await ok(dir, "puzzle", "hint", "add", "well", "It is red");
    await ok(dir, "puzzle", "attempt", "well", "iron");
    expect(
      (await ok(dir, "puzzle", "show", "well", "--json")).json?.data,
    ).toMatchObject({
      puzzleHints: ["It is red"],
      puzzleAttempts: 1,
    });
    // reveal shows a public puzzle to those there now
    await ok(dir, "puzzle", "reveal", "well");
    for (const v of [
      ["puzzle", "--json"],
      ["history", "--json"],
      ["scene", "--json"],
    ])
      expect(JSON.stringify((await ok(dir, ...v)).json)).not.toContain("rust");
  });
  it("a GM-only puzzle takes no place while the party is split, and one at reveal", async () => {
    const dir = campaign();
    await ok(dir, "module", "on", "puzzles");
    await ok(dir, "move", "tamsin", "--to", "square");
    await ok(
      dir,
      "puzzle",
      "add",
      "vault",
      "A vault door.",
      "--solution",
      "nine",
      "--gm",
    );
    const r = await bardoIn(dir, "puzzle", "reveal", "vault", "--json");
    expect((r.json?.error as { code?: string } | undefined)?.code).toBe(
      "USAGE",
    );
    await ok(dir, "puzzle", "reveal", "vault", "--at", "square");
    expect(
      (await ok(dir, "puzzle", "--as", "tamsin", "--json")).json?.data,
    ).toMatchObject({ puzzleList: [{ puzzleId: "vault" }] });
    expect(
      (await ok(dir, "puzzle", "--as", "wren", "--json")).json?.data,
    ).toEqual({ puzzleList: [] });
  });
});

describe("the recap check counts a puzzle's words as the party's only once they met it", () => {
  it("a riddle where nobody stands is the GM's prose", async () => {
    const dir = campaign();
    await ok(dir, "module", "on", "puzzles");
    await ok(dir, "session", "start");
    await ok(
      dir,
      "puzzle",
      "add",
      "well",
      "The drowned weathervane speaks",
      "--solution",
      "rust",
      "--at",
      "ford",
    );
    const r = await bardoIn(
      dir,
      "session",
      "end",
      "--recap",
      "They knew the drowned weathervane speaks.",
      "--json",
    );
    expect((r.json?.error as { code?: string } | undefined)?.code).toBe(
      "RECAP_LEAK",
    );
    await ok(dir, "travel", "wren", "tamsin", "--to", "ford");
    await ok(
      dir,
      "session",
      "end",
      "--recap",
      "They knew the drowned weathervane speaks.",
    );
  });
});

describe("undo of an old record names the knowledge of all who stood with the party", () => {
  it("as it did before sights", async () => {
    const dir = campaign();
    await ok(dir, "record", "The bell rang");
    const file = join(dir, ".bardo/events.jsonl");
    const lines = readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map((l) => {
        const e = JSON.parse(l);
        delete e.sights;
        return JSON.stringify(e);
      });
    writeFileSync(file, `${lines.join("\n")}\n`);
    const u = await ok(dir, "undo", "--gm");
    expect(u.stdout).toContain("knowledge of Hollis");
  });
});
