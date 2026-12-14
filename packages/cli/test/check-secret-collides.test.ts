import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

const put = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const holder = (secretAt: string) =>
  `---\nbardo: npc\nid: stranger\nname: "Odd Stranger"\nat: lantern-inn\nsecret:\n  at: ${JSON.stringify(secretAt)}\n---\nA stranger.\n`;

const campaign = (secretAt: string, extra: Record<string, string> = {}) => {
  const dir = copyExample();
  made.push(dirname(dir));
  put(dir, "npcs/stranger.md", holder(secretAt));
  for (const [path, text] of Object.entries(extra)) put(dir, path, text);
  return dir;
};
const run = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
};

const collides = async (dir: string) => {
  const r = await bardoIn(dir, "check", "--gm", "--json");
  const w = ((r.json?.data as { warnings?: unknown })?.warnings ?? []) as {
    code: string;
    message: string;
  }[];
  return w.filter((x) => x.code === "SECRET_COLLIDES");
};
const hits = async (dir: string, what: string) => {
  const found = await collides(dir);
  expect(found.map((w) => w.message).join("\n")).toContain(what);
};

describe("check --gm: a secret value that blanks what the party sees today", () => {
  it("names a party member, and a party view really blanks it", async () => {
    const dir = campaign("Tamsin");
    const [w] = await collides(dir);
    expect(w?.message).toContain('"Tamsin"');
    expect(w?.message).toContain("secret: at");
    expect(w?.message).toContain("the name of characters/tamsin.md");
    expect((await bardoIn(dir, "scene")).stdout).toContain("[hidden]");
  });

  it("names the text and fact a common word scrubs, as the party reads them", async () => {
    const [w] = await collides(campaign("scout"));
    expect(w?.message).toContain("a fact of characters/wren.md");
    expect(w?.message).toContain("the text of characters/wren.md");
  });

  it("matches a folded spelling", async () => {
    expect(await collides(campaign("TÁMSIN"))).toHaveLength(1);
  });

  it("matches the shown-as of someone present, and an alias of a known name", async () => {
    await hits(
      campaign("a hooded pilgrim"),
      "the name of npcs/hooded-pilgrim.md",
    );
    // no party view prints an alias, so one a secret matches blanks nothing
    const dir = campaign("Veiled Crow", {
      "npcs/crow.md": `---\nbardo: npc\nid: crow\nname: "Corvin"\naliases: ["Veiled Crow"]\nat: lantern-inn\n---\nA man.\n`,
    });
    expect(await collides(dir)).toEqual([]);
  });

  it("warns of the text of a claim the party learned, as the Knows lines show it", async () => {
    const dir = campaign("barred");
    expect(await collides(dir)).toEqual([]);
    await run(
      dir,
      "learn",
      "wren",
      "The cellar door is barred from the inside.",
    );
    await hits(dir, "a claim the party holds");
    expect((await bardoIn(dir, "scene", "--as", "wren")).stdout).toContain(
      "is [hidden] from",
    );
  });

  it("does not hide a failed state.json read: check --gm reports it", async () => {
    const dir = campaign("the cellar key under the third stair");
    const outside = join(dirname(dir), "outside.json");
    writeFileSync(outside, "{}");
    rmSync(join(dir, ".bardo/state.json"));
    symlinkSync(outside, join(dir, ".bardo/state.json"));
    const r = await bardoIn(dir, "check", "--gm", "--json");
    expect(JSON.stringify(r.json)).toContain("BAD_FILE");
  });

  it("stays silent for a specific multi-word secret that appears nowhere", async () => {
    expect(
      await collides(campaign("the cellar key under the third stair")),
    ).toEqual([]);
  });

  it("warns of a real name once the party has learned it, not before", async () => {
    const keeper = `---\nbardo: npc\nid: keeper\nname: "Maren Voss"\nshown_as: "the keeper"\nat: lantern-inn\n---\nA keeper.\n`;
    const dir = campaign("Maren Voss", { "npcs/keeper.md": keeper });
    expect(await collides(dir)).toEqual([]);
    await run(dir, "learn", "wren", "Her name", "--name", "keeper");
    await hits(dir, "the name of npcs/keeper.md");
    expect((await bardoIn(dir, "scene")).stdout).toContain("[hidden]");
  });

  it("warns of an NPC flagged hidden: true that the party sees in the scene", async () => {
    const ghost = `---\nbardo: npc\nid: ghost\nname: "Ghost"\nhidden: true\nat: lantern-inn\n---\nA ghost.\n`;
    const dir = campaign("Ghost", { "npcs/ghost.md": ghost });
    await hits(dir, "the name of npcs/ghost.md");
    expect((await bardoIn(dir, "scene")).stdout).toContain("[hidden]");
  });

  it("warns of a quest title, a clock name, a thread, a record and a counter name", async () => {
    const dir = campaign("silent bell");
    await run(
      dir,
      "quest",
      "add",
      "The silent bell",
      "--kind",
      "side",
      "--goal",
      "Find it",
    );
    await hits(dir, 'the quest "The silent bell"');
    const c = campaign("torch watch");
    await run(c, "clock", "add", "The torch watch", "4");
    await hits(c, "a clock");
    const t = campaign("who rang");
    await run(t, "thread", "add", "Who rang the bell at night?");
    await hits(t, "a thread");
    const r = campaign("grudge");
    await run(r, "record", "Hollis bears an old grudge");
    await hits(r, "the party's history");
    const k = campaign("fatigue");
    await run(k, "counter", "wren", "fatigue", "=2");
    await hits(k, "a counter or condition of characters/wren.md");
  });

  it("stays silent for a faction's prose, and for an entity the party has not met", async () => {
    const dir = campaign("moonless", {
      "factions/grey-lanterns.md": `---\nbardo: faction\nid: grey-lanterns\nname: "Grey Lanterns"\n---\nThey walk on moonless nights.\n`,
    });
    await run(dir, "module", "on", "factions");
    expect(await collides(dir)).toEqual([]);
    // things/brass-key.md lies at old-mill, where the party is not
    expect(await collides(campaign("brass"))).toEqual([]);
  });

  it("shows a party check nothing new: twins give the same text and json", async () => {
    const a = campaign("Tamsin");
    const b = campaign("the cellar key under the third stair");
    for (const args of [["check"], ["check", "--json"]]) {
      const x = await bardoIn(a, ...args);
      const y = await bardoIn(b, ...args);
      expect(x.stdout).toBe(y.stdout);
      expect(x.json).toEqual(y.json);
      expect(x.code).toBe(y.code);
    }
  });
});
