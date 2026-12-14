import { describe, expect, it } from "vitest";
import { checkCampaign } from "../src/commands/check.ts";
import { sha256Hex } from "../src/hash.ts";
import { type DiceLine, type EventLine, parseLog } from "../src/log/events.ts";
import type { ProgressClock } from "../src/story/clocks.ts";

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
const npc = (id: string, header: string, body = "Text.", at = "inn") =>
  file(
    `npcs/${id}.md`,
    `---\nbardo: npc\nid: ${id}\nname: "${id.toUpperCase()}"\nat: ${at}\n${header}---\n${body}\n`,
  );
const place = (id: string) =>
  file(
    `places/${id}.md`,
    `---\nbardo: place\nid: ${id}\nname: "${id}"\nexits: []\n---\n`,
  );
const base = [
  file(
    "characters/wren.md",
    '---\nbardo: character\nid: wren\nname: "Wren"\nat: inn\nfacts:\n  role: "scout"\ncounters:\n  fatigue: 1\n---\nA wiry scout.\n',
  ),
  place("inn"),
  place("mill"),
];
const run = (
  files: ReturnType<typeof file>[],
  extra: { gm?: boolean; clocks?: ProgressClock[] } = {},
) =>
  checkCampaign({
    configText: config,
    files: [...base, ...files],
    ...noLogs,
    gm: true,
    ...extra,
  }).warnings.filter((w) => w.code === "SECRET_COLLIDES");
const secret = (v: string) => `secret:\n  at: ${JSON.stringify(v)}\n`;
const clock = (name: string, gm?: true): ProgressClock => ({
  id: "c1",
  name,
  segments: 4,
  value: 0,
  made: 1,
  ...(gm ? { gm } : {}),
});

describe("SECRET_COLLIDES", () => {
  it("names the file, key, value and what the party sees blanked", () => {
    const [w] = run([npc("a", secret("Wren"))]);
    expect(w?.path).toBe("npcs/a.md");
    expect(w?.message).toBe(
      'Its secret: at is "Wren", which player views hide wherever it appears, so they show [hidden] where they now show the name of characters/wren.md. Make the value more specific ("the cellar key", not "key").',
    );
  });

  it("reads a fact, the prose, a counter name and a folded spelling as the views do", () => {
    const [w] = run([npc("a", secret("scout"))]);
    expect(w?.message).toContain("a fact of characters/wren.md");
    expect(w?.message).toContain("the text of characters/wren.md");
    expect(run([npc("a", secret("SCOUT"))])).toHaveLength(1);
    expect(run([npc("a", secret("fatigue"))])[0]?.message).toContain(
      "a counter or condition of characters/wren.md",
    );
  });

  it("matches the shown-as of someone present, never the name it hides", () => {
    const veiled = npc("bob", 'shown_as: "a hooded pilgrim"\n');
    expect(run([veiled, npc("a", secret("a hooded pilgrim"))])).toHaveLength(1);
    expect(run([veiled, npc("a", secret("Bob"))])).toEqual([]);
  });

  it("matches an NPC flagged hidden, never an alias (no view prints one)", () => {
    const plain = npc("c", 'aliases: ["Veiled Crow"]\n');
    expect(run([plain, npc("a", secret("véiled crow"))])).toEqual([]);
    const ghost = npc("ghost", "hidden: true\n");
    expect(run([ghost, npc("a", secret("Ghost"))])).toHaveLength(1);
  });

  it("matches the text of a claim the party holds, until it is forgotten", () => {
    const knows = (state: string) =>
      file(
        "knowledge/wren.md",
        `# What wren knows\n<!-- bardo:knowledge v1 holder:wren -->\n\n- The cellar door is barred from the inside. <!-- k:k_e792365a01485f176a49f0df observed ev:2 t:0${state} -->\n`,
      );
    const [w] = run([knows(""), npc("a", secret("barred"))]);
    expect(w?.message).toContain("a claim the party holds");
    expect(run([knows(" forgotten"), npc("a", secret("barred"))])).toEqual([]);
  });

  it("matches the name of a clock that is not the GM's, and a clock's own flag", () => {
    expect(
      run([npc("a", secret("torch watch"))], {
        clocks: [clock("The torch watch")],
      }),
    ).toHaveLength(1);
    expect(
      run([npc("a", secret("torch watch"))], {
        clocks: [clock("The torch watch", true)],
      }),
    ).toEqual([]);
  });

  it("is silent for what the party does not see: another place, a faction, a GM-only section, its own prose", () => {
    expect(run([npc("a", secret("the cellar key"))])).toEqual([]);
    const away = npc("bob", "", "far off", "mill");
    expect(run([away, npc("a", secret("Bob"))])).toEqual([]);
    expect(run([away, npc("a", secret("far off"))])).toEqual([]);
    const gmOnly = npc("c", "", "Fine.\n\n## GM only\n\nholds the cellar key");
    expect(run([gmOnly, npc("a", secret("cellar key"))])).toEqual([]);
    expect(run([npc("a", secret("ordinary"), "an ordinary man")])).toEqual([]);
    const cabal = file(
      "factions/cabal.md",
      '---\nbardo: faction\nid: cabal\nname: "Cabal"\n---\nmoonless nights\n',
    );
    expect(run([cabal, npc("a", secret("moonless"))])).toEqual([]);
  });

  it("lists three collisions and counts the rest", () => {
    const more = ["b", "c", "d", "e"].map((i) => npc(i, "", "a lantern burns"));
    const [w] = run([...more, npc("a", secret("lantern"))]);
    expect(w?.message).toContain("the text of npcs/d.md and 1 more.");
    expect(w?.message).toContain("npcs/c.md");
    expect(w?.message).not.toContain("npcs/e.md");
  });

  it("is a GM-only finding: a party check is the same with or without it", () => {
    expect(run([npc("a", secret("Wren"))], { gm: false })).toEqual([]);
    const report = (v: string) =>
      checkCampaign({
        configText: config,
        files: [...base, npc("a", secret(v))],
        ...noLogs,
      });
    expect(report("Wren")).toEqual(report("the cellar key"));
  });
});
