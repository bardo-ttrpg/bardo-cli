// The content rating, dead or out rollers, fight reminders, the purse in downtime, and the calls a turn saves.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { MODULE_IDS } from "@bardo/core";
import { afterAll, describe, expect, it } from "vitest";
import { guideAll, guideTopic } from "../src/templates/guide.ts";
import { bardoIn, cleanup, copyExample, tempDir } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const run = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r.stdout;
};
const all = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  return `${r.stdout}${r.stderr}`;
};
const fresh = async () => {
  const root = tempDir();
  made.push(root);
  const dir = join(root, "camp");
  await run(dir, "init", dir, "--name", "Play");
  return dir;
};
const example = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await run(dir, "setup", "done");
  await run(dir, "add", "npc", "Grub", "--at", "lantern-inn");
  return dir;
};

describe("the content rating", () => {
  it(
    "compiles each topic into lines and veils, and a new answer replaces only what it added",
    async () => {
      const dir = await fresh();
      await run(dir, "limits", "add", "line", "spiders");
      expect(await run(dir, "setup", "answer", "limits", "none")).toContain(
        "Next question: game",
      );
      await run(
        dir,
        "setup",
        "answer",
        "content",
        "sex=off",
        "violence=faded",
        "horror=shown",
      );
      const list = await run(dir, "limits");
      expect(list).toContain("sex (rating)");
      expect(list).toMatch(/veil \d+: violence \(rating\)/);
      expect(list).not.toContain("horror");
      const changed = await run(
        dir,
        "setup",
        "answer",
        "content",
        "violence=off",
      );
      expect(changed).toContain("Out of the limits list: veil");
      // a topic the new answer does not name keeps its limit
      await run(dir, "setup", "answer", "content", "--you-decide");
      const after = await run(dir, "limits");
      expect(after).toMatch(/line \d+: sex \(rating\)/);
      expect(after).not.toMatch(/veil \d+: violence/);
      expect(after).toContain("spiders");
      expect(after).toMatch(/line \d+: violence \(rating\)/);
      expect(
        await all(dir, "setup", "answer", "content", "sex=maybe"),
      ).toContain("USAGE");
      // the suffix is no word of the line: "rating" alone crosses nothing
      expect(
        await run(dir, "vet", "--gm", "--text=The guild's rating is high."),
      ).toContain("Clean");
    },
    60_000 * SLOW,
  );
  it("is in the guide: the answer and the provider's policy", () => {
    expect(guideAll("X", MODULE_IDS)).toContain("content rating");
    expect(guideAll("X", MODULE_IDS)).toContain("(rating)");
    expect(guideAll("X", MODULE_IDS)).toMatch(
      /provider's (own )?(content )?policy still applies/,
    );
  });
});

describe("recipes", () => {
  it("are one topic read on demand, not part of the core", () => {
    const r = guideTopic("recipes", []) ?? "";
    for (const h of [
      "Roll-under",
      "Sanity",
      "Magic",
      "Death",
      "Crafting",
      "vehicles",
      "Bases and upkeep",
      "Social conflict",
      "Pacing",
      "Ending a campaign",
    ])
      expect(r, h).toContain(h);
  });
});

describe("fewer round trips", () => {
  it(
    "a setup answer prints the next question's help, and a module switch only what changed",
    async () => {
      const dir = await fresh();
      const out = await run(dir, "setup", "answer", "game", "simple rules");
      expect(out).toContain("Next question: setting");
      expect(out).toContain("Ask it in your own words");
      const on = await run(dir, "module", "on", "combat");
      expect(on).toContain("Switched on: combat");
      expect(on).not.toContain("[off]");
    },
    60_000 * SLOW,
  );
  it(
    "record --narration vets and records in one call, and records nothing when it is flagged",
    async () => {
      const dir = await example();
      await run(
        dir,
        "add",
        "npc",
        "Zebediah Quell",
        "--shown-as",
        "a tall stranger",
        "--at",
        "lantern-inn",
      );
      const bad = await all(
        dir,
        "record",
        "A stranger arrives.",
        "--narration=Zebediah Quell walks in.",
        "--gm-reply",
      );
      expect(bad).toContain("NARRATION_LEAK");
      expect(bad).toContain("Zebediah Quell");
      expect(await run(dir, "history", "--gm")).not.toContain(
        "A stranger arrives.",
      );
      expect(await all(dir, "record", "x", "--narration=ok")).toContain(
        "USAGE",
      );
      const good = await run(
        dir,
        "record",
        "A stranger arrives.",
        "--narration=A tall stranger walks in.",
        "--gm-reply",
      );
      expect(good).toContain("Recorded");
      expect(good).toContain("Narration is clean");
    },
    60_000 * SLOW,
  );
});

describe("the content rating on an existing list", () => {
  it(
    "re-applies lost limits, works while paused",
    async () => {
      const dir = await fresh();
      await run(dir, "setup", "answer", "content", "sex=off");
      await run(dir, "limits", "remove", "1");
      await run(dir, "setup", "answer", "content", "sex=off");
      expect(await run(dir, "limits")).toContain("sex (rating)");
      await run(dir, "pause");
      await run(dir, "setup", "answer", "content", "violence=faded");
      expect(await run(dir, "limits")).toContain("violence (rating)");
    },
    60_000 * SLOW,
  );
});

describe("dead and out rollers", () => {
  it(
    "warns on their roll, and says nothing to the party about a condition it does not know",
    async () => {
      const dir = await example();
      expect(
        await all(dir, "roll", "d6", "--who", "wren", "--reason", "a"),
      ).not.toContain("ROLLER_OUT");
      await run(dir, "condition", "wren", "add", "dead");
      expect(
        await all(dir, "roll", "d8", "--who", "wren", "--reason", "b"),
      ).toContain("ROLLER_OUT");
      await run(dir, "condition", "grub", "add", "out", "--gm-reply");
      await run(
        dir,
        "move",
        "wren",
        "--to",
        "square",
        "--force",
        "--reason",
        "t",
      );
      await run(dir, "condition", "grub", "remove", "out");
      expect(
        await all(dir, "roll", "d10", "--who", "grub", "--gm", "--reason", "c"),
      ).not.toContain("ROLLER_OUT");
    },
    60_000 * SLOW,
  );
});

describe("fight reminders", () => {
  it(
    "warns on an out-of-turn roll, a time skip and a combatant at zero with no defeat rule",
    async () => {
      const dir = await example();
      await run(dir, "module", "on", "combat");
      await run(dir, "counter", "wren", "hp", "=3");
      await run(dir, "counter", "grub", "hp", "=3");
      await run(dir, "fight", "start", "wren", "grub", "--order", "wren,grub");
      expect(
        await all(dir, "roll", "d6", "--who", "wren", "--reason", "a"),
      ).not.toContain("OUT_OF_TURN");
      expect(
        await all(dir, "roll", "d8", "--who", "grub", "--reason", "b"),
      ).toContain("OUT_OF_TURN");
      expect(await all(dir, "time", "advance", "1d")).toContain(
        "FIGHT_RUNNING",
      );
      expect(await all(dir, "counter", "wren", "hp", "-1")).not.toContain(
        "NO_DEFEAT_RULE",
      );
      expect(await all(dir, "counter", "wren", "hp", "-5")).toContain(
        "NO_DEFEAT_RULE",
      );
      // an NPC's value is the GM's: the warning is the same above and below zero
      const above = await all(dir, "counter", "grub", "hp", "-1");
      const below = await all(dir, "counter", "grub", "hp", "-9");
      expect(above).toContain("NO_DEFEAT_RULE");
      expect(below).toBe(above);
      await run(dir, "fight", "settings", "--defeat", "hp<=0");
      expect(await all(dir, "counter", "grub", "hp", "-1")).not.toContain(
        "NO_DEFEAT_RULE",
      );
    },
    90_000 * SLOW,
  );
});

describe("downtime and money", () => {
  const ACTIVITY = `---
bardo: activity
id: lessons
check: notice
every: day
cost:
  - purse -5
results:
  - success: self skill +1
  - clue: self skill +1
  - nothing: self skill +1
---

Paid lessons.
`;
  it(
    "takes the base currency from the purse with the economy on, and refuses without it",
    async () => {
      const dir = await example();
      await run(dir, "module", "on", "downtime");
      writeFileSync(join(dir, "rules/lessons.md"), ACTIVITY);
      await run(dir, "check", "--accept");
      await run(dir, "rules", "approve", "notice");
      await run(dir, "rules", "approve", "lessons");
      await run(dir, "module", "off", "economy");
      expect(
        await all(dir, "downtime", "wren", "lessons", "--for", "2d"),
      ).toContain("economy");
      await run(dir, "module", "on", "economy");
      expect(
        await all(dir, "downtime", "wren", "lessons", "--for", "2d"),
      ).toContain("COST_UNPAID");
      await run(dir, "counter", "wren", "purse.mark", "=30");
      await run(dir, "counter", "wren", "skill", "=0");
      await run(dir, "downtime", "wren", "lessons", "--for", "2d");
      expect(await run(dir, "purse", "wren", "--json")).toContain("20");
    },
    90_000 * SLOW,
  );
});
