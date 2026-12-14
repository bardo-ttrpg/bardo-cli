import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

const campaign = (secretAt: string, extra: Record<string, string> = {}) => {
  const dir = copyExample();
  made.push(dirname(dir));
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  put(
    "npcs/stranger.md",
    `---\nbardo: npc\nid: stranger\nname: "Odd Stranger"\nat: lantern-inn\nsecret:\n  at: ${JSON.stringify(secretAt)}\n---\nA stranger.\n`,
  );
  for (const [path, text] of Object.entries(extra)) put(path, text);
  return dir;
};

const collides = async (dir: string) => {
  const r = await bardoIn(dir, "check", "--gm", "--json");
  const w = ((r.json?.data as { warnings?: unknown })?.warnings ?? []) as {
    code: string;
    message: string;
  }[];
  return w.filter((x) => x.code === "SECRET_COLLIDES");
};

describe("check: a secret value that a party view would use to blank visible text", () => {
  it("names the entity a secret value is the name of, and a party view really blanks it", async () => {
    const dir = campaign("Tamsin");
    const [w] = await collides(dir);
    expect(w?.message).toContain('"Tamsin"');
    expect(w?.message).toContain("characters/tamsin.md");
    expect(w?.message).toContain("secret: at");
    const scene = await bardoIn(dir, "scene");
    expect(scene.stdout).toContain("[hidden]");
  });

  it("names the text a common-word secret scrubs", async () => {
    const [w] = await collides(campaign("scout"));
    expect(w?.message).toContain("characters/wren.md");
  });

  it("matches a folded spelling", async () => {
    expect(await collides(campaign("TÁMSIN"))).toHaveLength(1);
  });

  it("matches an alias and a shown-as", async () => {
    const dir = campaign("Veiled Crow", {
      "npcs/crow.md": `---\nbardo: npc\nid: crow\nname: "Corvin"\naliases: ["Veiled Crow"]\nat: lantern-inn\n---\nA man.\n`,
    });
    expect((await collides(dir))[0]?.message).toContain("npcs/crow.md");
    const hid = campaign("a hooded pilgrim");
    expect((await collides(hid))[0]?.message).toContain(
      "npcs/hooded-pilgrim.md",
    );
  });

  it("does not warn for a specific secret that appears nowhere", async () => {
    expect(
      await collides(campaign("the cellar key under the third stair")),
    ).toEqual([]);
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
