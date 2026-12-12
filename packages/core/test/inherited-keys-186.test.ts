import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { decideAdd } from "../src/commands/add.ts";
import { decideSet } from "../src/commands/set.ts";
import { statsOf } from "../src/commands/stats.ts";
import { parseEntityFile, validKey } from "../src/entity/entityFile.ts";
import { isRefusal } from "../src/errors.ts";
import { secretStats } from "../src/fight/status.ts";
import type { Entity } from "../src/world.ts";

const INHERITED = Object.getOwnPropertyNames(Object.prototype).filter(validKey);

const ctx = {
  seq: 1,
  ts: "2026-11-18T10:00:00.000Z",
  today: "2026-11-18",
  secret: () => "",
  minute: 0,
};
const hero = (extra = ""): Entity => ({
  path: "characters/hero.md",
  header: parseEntityFile(
    `---\nbardo: character\nid: hero\nname: "Hero"\n${extra}---\n`,
  ).header as Entity["header"],
  body: "",
});

describe("a key every plain object inherits is a key like any other (#186)", () => {
  it("is among the keys the grammar lets through", () => {
    expect(INHERITED).toContain("constructor");
  });
  it("add takes it as a fact a rule typed", () => {
    for (const key of INHERITED) {
      const r = decideAdd(
        { kind: "npc", name: "Hollis", typedFacts: { [key]: 1 } },
        { config: defaultConfig("T"), entities: new Map(), paths: new Set() },
        ctx,
      );
      expect(isRefusal(r), key).toBe(false);
    }
  });
  it("add takes it as a fact", () => {
    for (const key of INHERITED) {
      const r = decideAdd(
        { kind: "npc", name: "Hollis", facts: [`${key}=1`] },
        { config: defaultConfig("T"), entities: new Map(), paths: new Set() },
        ctx,
      );
      expect(isRefusal(r)).toBe(false);
    }
  });
  it("add still refuses a key given twice", () => {
    const r = decideAdd(
      {
        kind: "npc",
        name: "Hollis",
        facts: ["constructor=1", "constructor=2"],
      },
      { config: defaultConfig("T"), entities: new Map(), paths: new Set() },
      ctx,
    );
    expect(isRefusal(r) && r.code).toBe("USAGE");
  });
  it("set takes it", () => {
    const e = hero();
    for (const key of INHERITED) {
      const r = decideSet(
        {
          id: "hero",
          assign: [`${key}=1`],
          secret: false,
          unset: [],
          reveal: [],
          gm: true,
          reason: null,
        },
        { entity: e, entities: new Map([["hero", e]]) },
        ctx,
      );
      expect(isRefusal(r)).toBe(false);
    }
  });
  it("a stat of that name is unknown, not not-a-number", () => {
    fc.assert(
      fc.property(fc.constantFrom(...INHERITED), (key) => {
        const r = statsOf([key], hero());
        expect(isRefusal(r) && r.code).toBe("UNKNOWN_STAT");
      }),
    );
  });
  it("a stat of that name is read when the entity has it", () => {
    expect(
      statsOf(["constructor"], hero("facts:\n  constructor: 3\n")),
    ).toEqual({
      constructor: 3,
    });
  });
  it("a secret of that name is no secret stat unless a number stands under it", () => {
    expect(secretStats(hero("secret:\n  constructor: 3\n"))).toEqual([]);
  });
});
