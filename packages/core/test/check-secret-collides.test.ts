import { describe, expect, it } from "vitest";
import { checkCampaign } from "../src/commands/check.ts";
import { sha256Hex } from "../src/hash.ts";
import { type DiceLine, type EventLine, parseLog } from "../src/log/events.ts";

const file = (path: string, text: string) => ({
  path,
  text,
  hash: sha256Hex(text),
});
const config = JSON.stringify({
  bardo: 1,
  name: "T",
  party: ["wren"],
  dice: null,
  style: { tone: null, narration: null },
});
const noLogs = {
  events: parseLog<EventLine>("", () => null),
  dice: parseLog<DiceLine>("", () => null),
};
const npc = (id: string, header: string, body = "Text.") =>
  file(
    `npcs/${id}.md`,
    `---\nbardo: npc\nid: ${id}\nname: "${id.toUpperCase()}"\nat: inn\n${header}---\n${body}\n`,
  );
const base = [
  file(
    "characters/wren.md",
    '---\nbardo: character\nid: wren\nname: "Wren"\nat: inn\nfacts:\n  role: "scout"\n---\nA wiry scout.\n',
  ),
  file(
    "places/inn.md",
    '---\nbardo: place\nid: inn\nname: "Inn"\nexits: []\n---\n',
  ),
];
const run = (files: ReturnType<typeof file>[], gm = true) =>
  checkCampaign({
    configText: config,
    files: [...base, ...files],
    ...noLogs,
    gm,
  }).warnings.filter((w) => w.code === "SECRET_COLLIDES");
const secret = (v: string) => `secret:\n  at: ${JSON.stringify(v)}\n`;

describe("SECRET_COLLIDES", () => {
  it("names the file, key, value and what is blanked", () => {
    const [w] = run([npc("a", secret("Wren"))]);
    expect(w?.path).toBe("npcs/a.md");
    expect(w?.message).toBe(
      'Its secret: at is "Wren", which player views hide wherever it appears, so they hide the name of characters/wren.md. Make the value more specific ("the cellar key", not "key").',
    );
  });

  it("matches a word of the prose and of a fact, as views read it", () => {
    const [w] = run([npc("a", secret("scout"))]);
    expect(w?.message).toContain("a fact of characters/wren.md");
    expect(w?.message).toContain("the text of characters/wren.md");
    expect(run([npc("a", secret("SCOUT"))])).toHaveLength(1);
  });

  it("matches an alias, a shown-as (not the name it hides) and folds accents", () => {
    const veiled = npc(
      "b",
      'aliases: ["Veiled Crow"]\nshown_as: "a hooded pilgrim"\n',
    );
    expect(run([veiled, npc("a", secret("veiled crow"))])).toHaveLength(0);
    expect(run([veiled, npc("a", secret("a hooded pilgrim"))])).toHaveLength(1);
    const plain = npc("c", 'aliases: ["Veiled Crow"]\n');
    expect(run([plain, npc("a", secret("Veiled Crow"))])).toHaveLength(1);
    expect(run([plain, npc("a", secret("véiled crow"))])).toHaveLength(1);
  });

  it("is silent for a specific value, a GM-only section, its own prose and a hidden place", () => {
    expect(run([npc("a", secret("the cellar key"))])).toEqual([]);
    const gmOnly = npc("b", "", "Fine.\n\n## GM only\n\nholds the cellar key");
    expect(run([gmOnly, npc("a", secret("cellar key"))])).toEqual([]);
    expect(run([npc("a", secret("ordinary"), "an ordinary man")])).toEqual([]);
    const ghost = file(
      "places/ghost.md",
      '---\nbardo: place\nid: ghost\nname: "Ghost Mill"\nhidden: true\nexits: []\n---\n',
    );
    expect(run([ghost, npc("a", secret("Ghost Mill"))])).toEqual([]);
  });

  it("lists three collisions and counts the rest", () => {
    const more = ["b", "c", "d", "e"].map((i) => npc(i, "", "a lantern burns"));
    const [w] = run([...more, npc("a", secret("lantern"))]);
    expect(w?.message).toContain("the text of npcs/d.md and 1 more.");
    expect(w?.message).toContain("npcs/c.md");
    expect(w?.message).not.toContain("npcs/e.md");
  });

  it("is a GM-only finding: a party check is the same with or without it", () => {
    const hit = run([npc("a", secret("Wren"))], false);
    expect(hit).toEqual([]);
    const withIt = checkCampaign({
      configText: config,
      files: [...base, npc("a", secret("Wren"))],
      ...noLogs,
    });
    const without = checkCampaign({
      configText: config,
      files: [...base, npc("a", secret("the cellar key"))],
      ...noLogs,
    });
    expect(withIt).toEqual(without);
  });
});
