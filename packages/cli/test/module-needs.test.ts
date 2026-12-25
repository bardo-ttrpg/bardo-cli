// Modules say what they still need, a switch reports stale and stranded state to the GM alone,
// and the GM's brief carries ids, the table line and nudges.
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample, tempDir } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const fresh = async () => {
  const root = tempDir();
  made.push(root);
  const dir = join(root, "camp");
  await run(dir, "init", dir, "--name", "Needs");
  return dir;
};
const run = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r.stdout;
};
const example = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await run(dir, "setup", "done");
  return dir;
};

describe("what a module still needs", () => {
  it(
    "lists useWhen and needs, says what is missing on module on, check --gm and brief --gm, and not in a player's check",
    async () => {
      const dir = await fresh();
      expect(await run(dir, "module")).toMatch(
        /Use when the rules have turn order or rounds\. Needs: a combat rule/,
      );
      const on = await run(dir, "module", "on", "combat", "calendar");
      expect(on).toContain("combat: needs a combat rule");
      expect(on).toContain("calendar: needs rules/world/calendar.md");
      expect(await run(dir, "check", "--gm")).toContain("MODULE_NEEDS");
      expect(await run(dir, "check")).not.toContain("MODULE_NEEDS");
      const brief = await run(dir, "brief", "--gm");
      expect(brief).toContain("and --defeat for when one is out");
      expect(await run(dir, "brief")).not.toContain("needs a");
    },
    60_000 * SLOW,
  );
  it(
    "keeps the modules answer's evidence",
    async () => {
      const dir = await fresh();
      await run(
        dir,
        "setup",
        "answer",
        "modules",
        "combat",
        "--why",
        "combat: chapter 4 has initiative",
      );
      expect(await run(dir, "setup", "--all", "--gm")).toContain(
        "combat (why: combat: chapter 4 has initiative)",
      );
      for (const view of [["--all"], ["--all", "--json"]])
        expect(await run(dir, "setup", ...view)).not.toContain("chapter 4");
      const again = await run(
        dir,
        "setup",
        "answer",
        "modules",
        "combat",
        "--why",
        "combat: chapter 4 has initiative",
        "--json",
      );
      expect(again).not.toContain("chapter 4");
    },
    60_000 * SLOW,
  );
  it(
    "counts the days not simulated when setup answer switched the simulation off",
    async () => {
      const dir = await example();
      await run(dir, "module", "on", "world", "simulation");
      await run(dir, "setup", "answer", "modules", "world");
      await run(dir, "time", "advance", "3d");
      const on = await run(dir, "module", "on", "simulation", "--gm-reply");
      expect(on).toContain("3 day(s) were not simulated");
    },
    60_000 * SLOW,
  );
});

describe("switching reports to the GM alone", () => {
  it(
    "stale durability and purse on the way back, hidden ways on the way out",
    async () => {
      const dir = await example();
      await run(dir, "module", "on", "items", "economy", "exploration");
      await run(dir, "add", "thing", "Old shield", "--at", "wren");
      await run(dir, "module", "off", "items", "economy");
      await run(dir, "counter", "old-shield", "durability", "=-5");
      await run(dir, "counter", "wren", "purse.mark", "=-9");
      const plain = await run(dir, "module", "on", "items", "economy");
      expect(plain).not.toContain("durability -5");
      expect(plain).toContain("--gm-reply also shows");
      const gm = await run(
        dir,
        "module",
        "on",
        "items",
        "economy",
        "--gm-reply",
      );
      expect(gm).toContain("old-shield has durability -5");
      expect(gm).toContain("wren has a negative purse (purse.mark -9)");
      await run(dir, "add", "place", "Cellar");
      await run(dir, "add", "place", "Attic");
      await run(dir, "exit", "attic", "cellar", "--gm");
      const off = await run(dir, "module", "off", "exploration", "--gm-reply");
      expect(off).toMatch(/1 hidden way\(s\)/);
    },
    60_000 * SLOW,
  );
});

describe("the GM's brief", () => {
  it(
    "writes NPC ids and the table line, and drops session zero's events",
    async () => {
      const dir = await fresh();
      await run(dir, "setup", "answer", "tone", "grim");
      await run(dir, "setup", "answer", "danger", "deadly");
      await run(dir, "add", "place", "Ford");
      await run(dir, "add", "character", "Wren", "--at", "ford");
      await run(dir, "add", "npc", "Old Bram", "--at", "ford");
      const brief = await run(dir, "brief", "--gm");
      expect(brief).toContain("Here: Old Bram [old-bram]");
      expect(brief).toContain("tone grim");
      expect(brief).toContain("danger deadly");
      expect(brief).not.toContain("Session zero: Tone");
    },
    60_000 * SLOW,
  );
});
