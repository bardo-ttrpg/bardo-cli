// Seven small decider defects (#215), and a fight turn kept by a leaver who rejoins (#214): each test fails on the commit before its fix.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile } from "@bardo/core";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const campaign = () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  return dir;
};
const codeOf = (r: { json?: Record<string, unknown> | null }) =>
  (r.json?.error as { code?: string } | undefined)?.code;

describe("flags that were accepted and ignored", () => {
  it("encounter add --from refuses conditions and writes nothing", async () => {
    const dir = campaign();
    await bardoIn(dir, "module", "on", "encounters");
    const r = await bardoIn(
      dir,
      "encounter",
      "add",
      "road",
      "--from",
      "starter:encounter-road",
      "--chance",
      "50",
      "--terrain",
      "swamp",
      "--time",
      "night",
      "--json",
    );
    expect(codeOf(r)).toBe("USAGE");
    expect(r.code).not.toBe(0);
    const again = await bardoIn(dir, "table", "show", "road", "--gm", "--json");
    expect(codeOf(again)).not.toBeUndefined();
  });

  it("create --assign refuses --at, --text and --by-rule", async () => {
    const dir = campaign();
    writeFileSync(
      join(dir, "rules/making.md"),
      `---\nbardo: creation\nid: making\nassign: true\nstats:\n  - grit: 2d6\n  - wits: 2d6\n---\n\nRoll.\n`,
    );
    await bardoIn(dir, "create", "ana", "Ana");
    const before = readFileSync(join(dir, "characters/ana.md"), "utf8");
    for (const flag of [
      ["--at", "lantern-inn"],
      ["--text", "tall"],
      ["--by-rule", "making"],
    ]) {
      const r = await bardoIn(
        dir,
        "create",
        "ana",
        "--assign",
        "grit=7",
        ...flag,
        "--json",
      );
      expect(codeOf(r), flag.join(" ")).toBe("USAGE");
    }
    expect(readFileSync(join(dir, "characters/ana.md"), "utf8")).toBe(before);
  });
});

describe("a quest step completed by solving a puzzle moves the quest", () => {
  it(
    "no QUEST_STALLED for the next 40 events, in the GM's view and the party's",
    async () => {
      const dir = campaign();
      await bardoIn(dir, "setup", "done");
      await bardoIn(dir, "module", "on", "puzzles");
      const added = await bardoIn(
        dir,
        "quest",
        "add",
        "The vault",
        "--kind",
        "side",
        "--goal",
        "Open the vault.",
        "--step",
        "Open the door",
        "--step",
        "Go in",
        "--json",
      );
      const quest = String(
        (added.json?.data as Record<string, unknown> | undefined)?.questId,
      );
      expect(quest, added.stdout).toMatch(/^q/);
      await bardoIn(
        dir,
        "puzzle",
        "add",
        "door",
        "A lock of five rings.",
        "--solution",
        "bell",
        "--quest",
        quest,
        "--step",
        "1",
      );
      for (let i = 0; i < 38; i++)
        await bardoIn(
          dir,
          "roll",
          "1d6",
          "--who",
          "wren",
          "--reason",
          "search",
        );
      const solved = await bardoIn(
        dir,
        "puzzle",
        "solve",
        "door",
        "--reason",
        "the bell",
      );
      expect(solved.code, solved.stdout + solved.stderr).toBe(0);
      for (let i = 0; i < 5; i++)
        await bardoIn(
          dir,
          "roll",
          "1d6",
          "--who",
          "wren",
          "--reason",
          "search",
        );
      for (const view of [[], ["--gm"]]) {
        const r = await bardoIn(dir, "check", ...view);
        expect(r.stdout + r.stderr, view.join(" ")).not.toContain(
          `Quest ${quest} has not moved`,
        );
      }
    },
    120_000 * SLOW,
  );
});

describe("buy grows only a stack that is still as a purchase writes it", () => {
  const stacks = (dir: string) =>
    readdirSync(join(dir, "things"))
      .map(
        (f) =>
          parseEntityFile(readFileSync(join(dir, "things", f), "utf8")).header,
      )
      .filter((h) => h?.facts.good === "rope");
  const start = async () => {
    const dir = campaign();
    await bardoIn(dir, "module", "on", "economy");
    await bardoIn(dir, "counter", "wren", "purse.mark", "=500");
    return dir;
  };
  const buy = async (dir: string) => {
    const r = await bardoIn(dir, "buy", "wren", "rope", "--price", "1m");
    expect(r.code, r.stdout + r.stderr).toBe(0);
  };

  it("a stack exactly as a purchase wrote it grows", async () => {
    const dir = await start();
    await buy(dir);
    await buy(dir);
    expect(stacks(dir).map((h) => h?.quantity)).toEqual([2]);
  });

  it.each([
    ["a condition", ["condition", "ID", "add", "burnt"]],
    ["a counter", ["counter", "ID", "durability", "=1"]],
    ["a fact", ["set", "ID", "dyed=red"]],
  ])(
    "a stack with %s stays as it is and a new thing is made",
    async (_n, cmd) => {
      const dir = await start();
      await buy(dir);
      const [first] = stacks(dir);
      const id = String(first?.id);
      const r = await bardoIn(dir, ...cmd.map((w) => (w === "ID" ? id : w)));
      expect(r.code, r.stdout + r.stderr).toBe(0);
      const marked = readFileSync(join(dir, "things", `${id}.md`), "utf8");
      await buy(dir);
      await buy(dir);
      expect(readFileSync(join(dir, "things", `${id}.md`), "utf8")).toBe(
        marked,
      );
      expect(stacks(dir).length).toBe(2);
    },
  );
});

describe("creation by rule keeps the type of the rule's facts", () => {
  it("a quoted number or boolean stays text, a number stays a number", async () => {
    const dir = campaign();
    writeFileSync(
      join(dir, "rules/making.md"),
      `---\nbardo: creation\nid: making\nstats:\n  - grit: 2d6\nfacts:\n  - badge: "007"\n  - sworn: "true"\n  - rank: 3\n  - vowed: true\n---\n\nRoll.\n`,
    );
    const r = await bardoIn(dir, "create", "ana", "Ana");
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const facts = parseEntityFile(
      readFileSync(join(dir, "characters/ana.md"), "utf8"),
    ).header?.facts;
    expect(facts).toMatchObject({
      badge: "007",
      sworn: "true",
      rank: 3,
      vowed: true,
    });
  });
});

describe("a combatant who leaves on their turn and rejoins after someone (#214)", () => {
  it("the turn passes on, so no one in between loses theirs, in the GM's view and the party's", async () => {
    const dir = campaign();
    await bardoIn(dir, "module", "on", "combat");
    const ok = async (...args: string[]) => {
      const r = await bardoIn(dir, ...args);
      expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
      return r.stdout;
    };
    await ok(
      "fight",
      "start",
      "wren",
      "tamsin",
      "hollis",
      "hooded-pilgrim",
      "--order",
      "wren,tamsin,hollis,hooded-pilgrim",
      "--force",
      "--reason",
      "t",
    );
    await ok("fight", "leave", "wren");
    expect(await ok("fight", "join", "wren", "--after", "hollis")).toContain(
      "Tamsin",
    );
    for (const view of [[], ["--gm"]])
      expect(await ok("fight", ...view), view.join(" ")).toMatch(
        /Round 1: Tamsin's turn/,
      );
    expect(await ok("fight", "turn")).toContain("Round 1: Hollis's turn");
    expect(await ok("fight", "turn")).toContain("Round 1: Wren's turn");
    expect(await ok("fight", "turn")).toContain("a hooded pilgrim's turn");
    expect(await ok("fight", "turn")).toContain("Round 2: Tamsin's turn");
  });
});
