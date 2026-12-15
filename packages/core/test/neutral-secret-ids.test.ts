// A secret place or faction made without --shown-as or --id gets a neutral id, `<kind>-<n>`.
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { type AddInput, decideAdd } from "../src/commands/add.ts";
import { checkCampaign } from "../src/commands/check.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { isRefusal } from "../src/errors.ts";
import { sha256Hex } from "../src/hash.ts";
import { type DiceLine, type EventLine, parseLog } from "../src/log/events.ts";
import type { CommitContext, Entity } from "../src/world.ts";

const ctx: CommitContext = {
  seq: 4,
  ts: "2026-11-20T10:00:00.000Z",
  today: "2026-11-20",
  secret: () => "",
  minute: 0,
};
const entity = (text: string): Entity => {
  const { header, body } = parseEntityFile(text);
  if (!header) throw new Error("no header");
  return { path: `places/${header.id}.md`, header, body };
};
const world = (...texts: string[]) => ({
  config: { ...defaultConfig("T"), modules: ["exploration", "factions"] },
  entities: new Map(
    texts.map((t) => {
      const e = entity(t);
      return [e.header.id, e] as const;
    }),
  ),
  paths: new Set<string>(),
});
const placeText = (id: string, extra = "") =>
  `---\nbardo: place\nid: ${id}\nname: "${id}"\nexits: []\n${extra}---\n`;
const add = (input: AddInput, w = world(placeText("inn"))) => {
  const r = decideAdd(input, w, ctx);
  if (isRefusal(r)) throw new Error(`${r.code}: ${r.message}`);
  return r;
};

describe("a secret entity without shown-as or id", () => {
  it("a secret place gets place-1, then the next free number", () => {
    const first = add({ kind: "place", name: "The Tide Caves", gm: true });
    expect(first.output.id).toBe("place-1");
    expect(first.output.neutralId).toBe(true);
    const second = add(
      { kind: "place", name: "The Tide Caves", gm: true },
      world(placeText("inn"), placeText("place-1"), placeText("place-2")),
    );
    expect(second.output.id).toBe("place-3");
  });
  it("skips an id an exit already leads to", () => {
    const w = world(
      `---\nbardo: place\nid: inn\nname: "Inn"\nexits:\n  - place-1: 5\n---\n`,
    );
    expect(add({ kind: "place", name: "Caves", gm: true }, w).output.id).toBe(
      "place-2",
    );
  });
  it("a secret faction gets faction-<n>", () => {
    expect(
      add({ kind: "faction", name: "The Pale Hand", gm: true }).output.id,
    ).toBe("faction-1");
  });
  it("never holds a word of the name", () => {
    const r = add({ kind: "place", name: "Place Place", gm: true });
    expect(r.output.id).toBe("place-1");
  });
  it("an explicit --id is kept and not marked neutral", () => {
    const r = add({ kind: "place", name: "Caves", gm: true, id: "cellar-b" });
    expect(r.output.id).toBe("cellar-b");
    expect(r.output.neutralId).toBeUndefined();
  });
  it("--shown-as keeps its own id", () => {
    const r = add({
      kind: "place",
      name: "The Old Mill",
      gm: true,
      shownAs: "a dark opening",
    });
    expect(r.output.id).toBe("dark-opening");
    expect(r.output.neutralId).toBeUndefined();
  });
  it("an open place and an open faction keep the id made from the name", () => {
    expect(add({ kind: "place", name: "The Tide Caves" }).output.id).toBe(
      "the-tide-caves",
    );
    expect(add({ kind: "faction", name: "The Pale Hand" }).output.id).toBe(
      "the-pale-hand",
    );
  });
  it("the made id is the same for the same campaign", () => {
    const a = add({ kind: "place", name: "Caves", gm: true });
    const b = add({ kind: "place", name: "Other", gm: true });
    expect(a.output.id).toBe(b.output.id);
  });
});

const file = (path: string, text: string) => ({
  path,
  text,
  hash: sha256Hex(text),
});
const noLogs = {
  events: parseLog<EventLine>("", () => null),
  dice: parseLog<DiceLine>("", () => null),
};
const check = (gm: boolean, files: ReturnType<typeof file>[]) =>
  checkCampaign({
    configText: JSON.stringify({
      bardo: 1,
      name: "T",
      party: [],
      dice: null,
      style: { tone: null, narration: null },
    }),
    files,
    ...noLogs,
    gm,
  });
const codes = (r: ReturnType<typeof check>) =>
  r.warnings.filter((i) => i.code === "ID_REVEALS_NAME");

describe("check on a secret place whose id comes from its name", () => {
  const old = file(
    "places/the-tide-caves.md",
    '---\nbardo: place\nid: the-tide-caves\nname: "The Tide Caves"\nhidden: true\nexits: []\n---\n',
  );
  it("warns with --gm and names the neutral form", () => {
    const [w] = codes(check(true, [old]));
    expect(w?.message).toContain("place-<n>");
  });
  it("says nothing in a party check", () => {
    expect(codes(check(false, [old]))).toEqual([]);
  });
  it("accepts a neutral id and a shown-as id", () => {
    const neutral = file(
      "places/place-3.md",
      '---\nbardo: place\nid: place-3\nname: "The Tide Caves"\nhidden: true\nexits: []\n---\n',
    );
    const shown = file(
      "places/dark-opening.md",
      '---\nbardo: place\nid: dark-opening\nname: "The Tide Caves"\nshown_as: "a dark opening"\nhidden: true\nexits: []\n---\n',
    );
    expect(codes(check(true, [neutral, shown]))).toEqual([]);
  });
  it("ignores an open place with its name in its id", () => {
    const open = file(
      "places/the-tide-caves.md",
      '---\nbardo: place\nid: the-tide-caves\nname: "The Tide Caves"\nexits: []\n---\n',
    );
    expect(codes(check(true, [open]))).toEqual([]);
  });
});
