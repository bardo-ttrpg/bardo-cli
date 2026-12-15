// Issue #270 (follow-up to #260 F): the --gm-reply of every command that names an entity in its
// reply names one the party has not learned by its shown-as, never its real name, in the text and
// in --json alike. A player's reply and every player view read as before: the log keeps the real
// names the party's sight is made from, and the GM's line is kept apart (Plan.gmSummary).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

/** The names the party has not learned: the pilgrim (Sister Ide) and the things made below. */
const REAL = ["Sister Ide", "Silver Locket", "Cult Reliquary"];

const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};

/** The example campaign, with a hidden locket and box in the hooded pilgrim's hands. */
const campaign = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await ok(dir, "module", "on", "items", "economy", "factions");
  await ok(
    dir,
    "add",
    "thing",
    "Silver Locket",
    "--shown-as",
    "a tarnished locket",
    "--at",
    "hooded-pilgrim",
  );
  await ok(
    dir,
    "add",
    "thing",
    "Cult Reliquary",
    "--shown-as",
    "a battered box",
    "--at",
    "hooded-pilgrim",
    "--capacity",
    "5",
  );
  return dir;
};

/** A --gm-reply in the text form: it reads `line`, and none of the real names. */
const text = async (dir: string, line: string, ...args: string[]) => {
  const r = await ok(dir, ...args, "--gm-reply");
  expect(r.stdout, args.join(" ")).toContain(line);
  for (const real of REAL) expect(r.stdout, args.join(" ")).not.toContain(real);
};
/** The same in --json: the whole envelope names none of them, and `line` is in it. */
const json = async (dir: string, line: string, ...args: string[]) => {
  const r = await ok(dir, ...args, "--gm-reply", "--json");
  expect(r.stdout, args.join(" ")).toContain(line);
  for (const real of REAL) expect(r.stdout, args.join(" ")).not.toContain(real);
};
/** A refusal, text and --json: its message reads `line` and none of the real names. */
const refused = async (dir: string, line: string, ...args: string[]) => {
  const t = await bardoIn(dir, ...args, "--gm-reply");
  expect(t.code, t.stdout).not.toBe(0);
  const j = await bardoIn(dir, ...args, "--gm-reply", "--json");
  for (const r of [t, j]) {
    const out = r.stdout + r.stderr;
    expect(out, args.join(" ")).toContain(line);
    for (const real of REAL) expect(out, args.join(" ")).not.toContain(real);
  }
};

describe("a --gm-reply names an entity the party has not learned by its shown-as", () => {
  it("equip and unequip", async () => {
    const dir = await campaign();
    await text(
      dir,
      "a hooded pilgrim equipped a tarnished locket",
      "equip",
      "hooded-pilgrim",
      "tarnished-locket",
    );
    await json(
      dir,
      "a hooded pilgrim unequipped a tarnished locket",
      "unequip",
      "hooded-pilgrim",
      "tarnished-locket",
    );
  });

  it("give into and out of a container", async () => {
    const dir = await campaign();
    await text(
      dir,
      "a tarnished locket went into a battered box",
      "give",
      "tarnished-locket",
      "--into",
      "battered-box",
    );
    await json(
      dir,
      "a tarnished locket went to a hooded pilgrim out of a battered box",
      "give",
      "tarnished-locket",
      "--out-of",
      "battered-box",
    );
  });

  it("bond, as holder and as the one it is toward", async () => {
    const dir = await campaign();
    await text(
      dir,
      "a hooded pilgrim is now hostile to Wren",
      "bond",
      "hooded-pilgrim",
      "wren",
      "hostile",
    );
    await json(
      dir,
      "Wren is now friendly to a hooded pilgrim",
      "bond",
      "wren",
      "hooded-pilgrim",
      "friendly",
    );
  });

  it("faction join and leave", async () => {
    const dir = await campaign();
    await ok(dir, "add", "faction", "Grey Order", "--id", "grey-order");
    await text(
      dir,
      "a hooded pilgrim",
      "faction",
      "join",
      "grey-order",
      "hooded-pilgrim",
    );
    await json(
      dir,
      "a hooded pilgrim",
      "faction",
      "leave",
      "grey-order",
      "hooded-pilgrim",
    );
  });

  it("pay, and a trade", async () => {
    const dir = await campaign();
    await ok(dir, "counter", "hooded-pilgrim", "purse.mark", "=500");
    await text(
      dir,
      "a hooded pilgrim paid Tamsin",
      "pay",
      "hooded-pilgrim",
      "tamsin",
      "3",
      "mark",
    );
    await json(
      dir,
      "a hooded pilgrim bought 1 × ale",
      "buy",
      "hooded-pilgrim",
      "ale",
      "--price",
      "2",
    );
    await text(
      dir,
      "a hooded pilgrim sold 1 × ale",
      "sell",
      "hooded-pilgrim",
      "ale",
      "--price",
      "1",
    );
  });

  it("item roll", async () => {
    const dir = await campaign();
    await ok(dir, "table", "add", "loot", "--from", "starter:items-gear");
    await text(
      dir,
      "it went to a hooded pilgrim",
      "item",
      "roll",
      "loot",
      "--to",
      "hooded-pilgrim",
      "--reason",
      "a find",
    );
    await json(
      dir,
      "it went to a hooded pilgrim",
      "item",
      "roll",
      "loot",
      "--to",
      "hooded-pilgrim",
      "--reason",
      "a find",
    );
  });

  it("advance, its line and its refusal", async () => {
    const dir = await campaign();
    writeFileSync(
      join(dir, "rules/growth.md"),
      "---\nbardo: advancement\nid: growth\nexperience: xp\nlevel: level\nlevels:\n  - 2 at 10: counter hp +2\n---\n\nA level at 10.\n",
    );
    await ok(dir, "xp", "hooded-pilgrim", "10");
    await text(
      dir,
      "a hooded pilgrim reached level 2",
      "advance",
      "hooded-pilgrim",
    );
    await refused(
      dir,
      "a hooded pilgrim is at level 2, the highest",
      "advance",
      "hooded-pilgrim",
    );
    await ok(dir, "undo", "--gm");
    await json(
      dir,
      "a hooded pilgrim reached level 2",
      "advance",
      "hooded-pilgrim",
    );
  });

  it("downtime", async () => {
    const dir = await campaign();
    await ok(dir, "module", "on", "downtime");
    writeFileSync(
      join(dir, "rules/training.md"),
      '---\nbardo: activity\nid: training\nname: "Sword training"\ncheck: notice\nevery: week\nresults:\n  - nothing: self gains sore for 1d\n---\n\nA week.\n',
    );
    await ok(dir, "check", "--accept");
    await ok(dir, "rules", "approve", "notice");
    await ok(dir, "counter", "hooded-pilgrim", "wits", "=1");
    await text(
      dir,
      "a hooded pilgrim spent",
      "downtime",
      "hooded-pilgrim",
      "training",
      "--for",
      "7d",
    );
    await json(
      dir,
      "a hooded pilgrim spent",
      "downtime",
      "hooded-pilgrim",
      "training",
      "--for",
      "7d",
    );
  });

  it("a condition that ends during the period is named by its shown-as, in downtime and time advance", async () => {
    const dir = await campaign();
    await ok(dir, "module", "on", "downtime");
    writeFileSync(
      join(dir, "rules/training.md"),
      '---\nbardo: activity\nid: training\nname: "Sword training"\ncheck: notice\nevery: week\nresults:\n  - nothing: self gains sore for 1d\n---\n\nA week.\n',
    );
    await ok(dir, "check", "--accept");
    await ok(dir, "rules", "approve", "notice");
    await ok(dir, "counter", "hooded-pilgrim", "wits", "=1");
    const cmds = [
      [
        "a hooded pilgrim is no longer sore",
        "downtime",
        "hooded-pilgrim",
        "training",
        "--for",
        "7d",
      ],
      [
        '"name":"a hooded pilgrim"},"condition":"sore"',
        "time",
        "advance",
        "1d",
      ],
    ];
    for (const [tail = "", ...args] of cmds) {
      for (const form of [[], ["--json"]]) {
        await ok(
          dir,
          "condition",
          "hooded-pilgrim",
          "add",
          "sore",
          "--for",
          "1h",
        );
        const r = await ok(dir, ...args, "--gm-reply", ...form);
        for (const real of REAL)
          expect(r.stdout, args.join(" ")).not.toContain(real);
        if (form.length) expect(r.stdout, args.join(" ")).toContain(tail);
      }
    }
  });

  it("a roll refused for a target who is not there, and a check's effect refused", async () => {
    const dir = await campaign();
    await ok(dir, "move", "hooded-pilgrim", "--to", "square");
    await refused(
      dir,
      "a hooded pilgrim is not where Wren is",
      "roll",
      "2d6",
      "--who",
      "wren",
      "--target",
      "hooded-pilgrim",
      "--reason",
      "a look",
    );
    await refused(
      dir,
      "Wren is not where a hooded pilgrim is",
      "roll",
      "2d6",
      "--who",
      "hooded-pilgrim",
      "--target",
      "wren",
      "--reason",
      "a look",
    );
    await ok(
      dir,
      "rules",
      "add",
      "strike",
      "--roll",
      "2d6",
      "--band",
      "7+:hit",
      "--band=-6:miss",
      "--effect",
      "cost: self stamina -1",
    );
    await ok(dir, "rules", "approve", "strike");
    await refused(
      dir,
      "a hooded pilgrim has no counter “stamina”",
      "roll",
      "--check",
      "strike",
      "--who",
      "hooded-pilgrim",
    );
  });

  it("tell, counter, condition, a clue found and a plain give already read so", async () => {
    const dir = await campaign();
    await text(
      dir,
      "a hooded pilgrim",
      "tell",
      "hooded-pilgrim",
      "wren",
      "--about",
      "hooded-pilgrim",
    );
    await json(
      dir,
      "a hooded pilgrim",
      "counter",
      "hooded-pilgrim",
      "hp",
      "-1",
    );
    await text(
      dir,
      "a hooded pilgrim is now prone",
      "condition",
      "hooded-pilgrim",
      "add",
      "prone",
    );
    await json(
      dir,
      "a tarnished locket",
      "give",
      "tarnished-locket",
      "--to",
      "wren",
    );
    const clue = await ok(dir, "clue", "add", "A smudge", "--json");
    const id = (clue.json?.data as { clueId?: string } | undefined)?.clueId;
    const found = await ok(
      dir,
      "clue",
      "found",
      String(id),
      "--by",
      "hooded-pilgrim",
    );
    for (const real of REAL) expect(found.stdout).not.toContain(real);
  });

  it("the party's own views and replies do not change with a --gm-reply", async () => {
    const run = async (gm: string[]) => {
      const dir = await campaign();
      await ok(dir, "counter", "hooded-pilgrim", "purse.mark", "=500");
      const out: string[] = [];
      for (const args of [
        ["equip", "hooded-pilgrim", "tarnished-locket"],
        ["unequip", "hooded-pilgrim", "tarnished-locket"],
        ["give", "tarnished-locket", "--into", "battered-box"],
        ["give", "tarnished-locket", "--out-of", "battered-box"],
        ["bond", "hooded-pilgrim", "wren", "hostile"],
        ["pay", "hooded-pilgrim", "tamsin", "3", "mark"],
        ["buy", "hooded-pilgrim", "ale", "--price", "2"],
      ])
        await ok(dir, ...args, ...gm);
      for (const view of [
        ["history"],
        ["history", "--as", "wren"],
        ["scene"],
        ["scene", "--as", "tamsin"],
        ["brief"],
      ])
        for (const j of [[], ["--json"]]) {
          const r = await bardoIn(dir, ...view, ...j);
          out.push(
            `$ ${[...view, ...j].join(" ")}\n${r.stdout.replace(/"ts":"[^"]*"/g, "")}`,
          );
        }
      return out.join("\n");
    };
    expect(await run(["--gm-reply"])).toBe(await run([]));
  });
});
