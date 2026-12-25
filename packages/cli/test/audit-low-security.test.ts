// The 2026-12 audit's low secrecy findings: what a party reply must not say.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defaultConfig, fightView, makeLens, tableShow } from "@bardo/core";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const campaign = () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  return dir;
};
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const reply = async (dir: string, ...args: string[]) =>
  (await bardoIn(dir, ...args, "--json")).stdout;

describe("party replies (audit, low)", () => {
  it("a cost that cannot be paid does not say an NPC's counter", async () => {
    const dir = campaign();
    await ok(dir, "module", "on", "downtime");
    writeFileSync(
      join(dir, "rules/training.md"),
      '---\nbardo: activity\nid: training\nname: "Training"\ncheck: notice\nevery: week\ncost:\n  - self supplies -50\nresults:\n  - success: self skill +1\n---\n',
    );
    await ok(dir, "check", "--accept");
    await ok(dir, "rules", "approve", "notice");
    await ok(dir, "counter", "hollis", "supplies", "=37", "--gm-reply");
    await ok(dir, "set", "hollis", "wits=1", "--gm");
    const args = ["downtime", "hollis", "training", "--for", "1w"];
    const party = await reply(dir, ...args);
    expect(party).toContain("COST_UNPAID");
    expect(party).not.toContain("37");
    expect(await reply(dir, ...args, "--gm-reply")).toContain("37");
  });

  it("advance does not say what a stat that is no number holds", async () => {
    const dir = campaign();
    writeFileSync(
      join(dir, "rules/growth.md"),
      "---\nbardo: advancement\nid: growth\nlevels:\n  - 2 at 10: stat grit +1\n---\n",
    );
    await ok(dir, "check", "--accept");
    await ok(dir, "counter", "wren", "xp", "=10");
    await ok(dir, "set", "wren", "grit=zqvalue", "--gm");
    const party = await reply(dir, "advance", "wren");
    expect(party).toContain("STAT_NOT_NUMBER");
    expect(party).not.toContain("zqvalue");
  });

  it("fight start does not say an absent NPC is defeated", async () => {
    const dir = campaign();
    await ok(dir, "condition", "hooded-pilgrim", "add", "defeated");
    await ok(dir, "move", "wren", "--to", "square");
    await ok(dir, "move", "tamsin", "--to", "square");
    const r = await reply(dir, "fight", "start", "wren", "hooded-pilgrim");
    expect(r).toContain("NOT_HERE");
    expect(r).not.toContain("ALREADY_DEFEATED");
  });

  it("a tick that changes nothing does not say where the clock stands", async () => {
    const dir = campaign();
    await ok(dir, "clock", "add", "Ritual", "4", "--id", "ritual");
    const r = await ok(dir, "clock", "tick", "ritual", "--", "-1");
    expect(r.stdout).not.toContain("at its end");
  });

  it("an encounter roll takes a secret place for no place", async () => {
    const dir = campaign();
    await ok(dir, "module", "on", "encounters");
    await ok(dir, "module", "on", "exploration");
    await ok(dir, "add", "place", "Vault", "--id", "vault", "--gm");
    const r = await reply(dir, "encounter", "roll", "--at", "vault");
    expect(r).toContain("UNKNOWN_ENTITY");
  });

  it("brief prints a bond note with its names, not its tokens", async () => {
    const dir = campaign();
    await ok(
      dir,
      ...["bond", "hooded-pilgrim", "party", "friendly"],
      ...["--note", "Sister Ide owes them"],
    );
    const r = await reply(dir, "brief");
    expect(r).toContain("owes them");
    expect(r).not.toMatch(/~[0-9a-f]{8}/);
  });

  it("table roll --who reads an unmet thing as no one", async () => {
    const dir = campaign();
    mkdirSync(join(dir, "tables"), { recursive: true });
    writeFileSync(
      join(dir, "tables/loot.md"),
      '---\nbardo: table\nid: loot\nname: "Loot"\n---\n\n- a\n- b\n',
    );
    await ok(dir, "check", "--accept");
    const r = await reply(dir, "table", "roll", "loot", "--who", "brass-key");
    expect(r).toContain("UNKNOWN_ENTITY");
  });
});

describe("what core shows and vets (audit, low)", () => {
  const table = (id: string, head: string, entry: string) => ({
    text: `---\nbardo: table\nid: ${id}\nname: "X"\n${head}---\n\n- ${entry}\n- b\n`,
  });

  it("table show does not name a GM-only table a player table reaches", async () => {
    const { parseTableFile } = await import("@bardo/core");
    const file = (id: string, head: string, entry: string) => {
      const { text } = table(id, head, entry);
      return { text, parse: parseTableFile(text) };
    };
    const files = new Map([
      ["open", file("open", "", "{table:zqplot}")],
      ["zqplot", file("zqplot", "gm: true\n", "a")],
    ]);
    expect(JSON.stringify(tableShow("open", files, false))).not.toContain(
      "zqplot",
    );
  });

  it("vet finds a hidden name with punctuation and a wrapped GM sentence", async () => {
    const dir = campaign();
    writeFileSync(
      join(dir, "npcs/zq.md"),
      '---\nbardo: npc\nid: zq\nname: "Dr. Zq"\nshown_as: "a doctor"\nsecret:\n  code: "St. Vexil"\n---\n\n## GM only\n\nHe keeps\nthe stolen bell\nbeneath the floor.\n',
    );
    await ok(dir, "check", "--accept");
    const r = await reply(
      dir,
      ...["vet", "--gm"],
      "--text=The word is St. Vexil, and he keeps the stolen bell beneath the floor.",
    );
    expect(r).toContain("SECRET_VALUE");
    expect(r).toContain("GM_ONLY_TEXT");
  });
});

describe("fight and recap (audit, low)", () => {
  it("a player view reads no side standing from an exit it did not see", () => {
    const lens = makeLens(
      { kind: "party" },
      { config: defaultConfig("T"), entities: new Map(), claims: [] },
    );
    const view = (saw: boolean) =>
      fightView(
        lens,
        new Map(),
        {
          action: "status",
          round: 1,
          turns: 0,
          current: null,
          order: [
            { id: "a", init: null, in: true, secretInit: false, side: "us" },
            { id: "b", init: null, in: false, secretInit: false, side: "them" },
          ],
          standing: "us",
        },
        undefined,
        null,
        () => saw,
      );
    expect(view(true)).toHaveProperty("standing", "us");
    expect(view(false)).not.toHaveProperty("standing");
  });

  it("a recap copying an unmet place, or a secret quest's clue, is flagged", async () => {
    const dir = campaign();
    await ok(
      dir,
      ...["quest", "add", "hunt", "--kind", "secret", "--goal", "find it"],
    );
    await ok(
      dir,
      ...[
        "quest",
        "clue",
        /q[0-9a-f]{12}/.exec(await reply(dir, "quest", "list", "--gm"))?.[0] ??
          "",
        "Muddy bootprints circle the granary twice before dawn",
      ],
    );
    await ok(dir, "session", "start");
    for (const recap of [
      "Flat stones cross the brook where it runs wide and shallow.",
      "Muddy bootprints circle the granary twice before dawn.",
    ]) {
      const r = await reply(dir, "session", "end", "--recap", recap);
      expect(r, recap).toContain("RECAP");
    }
  });

  it("selling does not tell a good that was changed out of sight", async () => {
    const dir = campaign();
    await ok(dir, "module", "on", "economy");
    await ok(dir, "add", "thing", "Sack", "--id", "sack", "--at", "wren");
    await ok(dir, "set", "sack", "good=grain", "--gm");
    const sold = await reply(dir, "sell", "wren", "sack", "--price", "1");
    expect(sold).toContain('"ok":true');
    expect(sold).not.toContain("grain");
  });
});

describe("an id the party has not met reads as no id (audit, low)", () => {
  it.each([
    ["xp", ["xp", "ID", "5"]],
    ["advance", ["advance", "ID"]],
    ["downtime", ["downtime", "ID", "training", "--for", "1w"]],
    ["route", ["route", "wren", "--to", "ID"]],
    [
      "time schedule",
      ["time", "schedule", "a bell", "--in", "1h", "--at", "ID"],
    ],
  ])("%s", async (_, args) => {
    const dir = campaign();
    await ok(dir, "module", "on", "downtime");
    await ok(dir, "module", "on", "exploration");
    writeFileSync(
      join(dir, "rules/growth.md"),
      "---\nbardo: advancement\nid: growth\nlevels:\n  - 2 at 10: stat grit +1\n---\n",
    );
    writeFileSync(
      join(dir, "rules/training.md"),
      '---\nbardo: activity\nid: training\nname: "Training"\ncheck: notice\nevery: week\nresults:\n  - success: self skill +1\n---\n',
    );
    writeFileSync(
      join(dir, "npcs/zed.md"),
      '---\nbardo: npc\nid: zed\nname: "Zed"\nat: old-mill\n---\n',
    );
    await ok(dir, "check", "--accept");
    await ok(dir, "rules", "approve", "notice");
    const of = async (id: string) =>
      (await reply(dir, ...args.map((a) => (a === "ID" ? id : a)))).replaceAll(
        id,
        "X",
      );
    // a place for the two that name one, a person for the rest
    // something of the wrong kind that the party has not met
    const hidden = args[0] === "time" ? "zed" : "ford";
    expect(await of(hidden)).toBe(await of("nosuch"));
  });
});
