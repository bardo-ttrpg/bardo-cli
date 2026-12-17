import { describe, expect, it } from "vitest";
import {
  DEFAULT_PACK,
  type EventLine,
  type Fight,
  type FightEffects,
  hitsOf,
  isSight,
  MAX_ATTEMPTS,
  MAX_ENCOUNTER_CHANCE,
  parsePuzzle,
  parseShard,
  sawGoOut,
  sha256Hex,
  shardOf,
  validatePack,
} from "../src/index.ts";

const puzzle = (over: Record<string, unknown> = {}) => ({
  id: "lock",
  text: "A lock with four dials.",
  solution: "1234",
  hints: [],
  attempts: 0,
  made: 1,
  ...over,
});

describe("numbers read from files stay inside their bounds", () => {
  it("a puzzle's attempts run from 0 to MAX_ATTEMPTS", () => {
    expect(parsePuzzle(puzzle({ attempts: 0 }))).not.toBeNull();
    expect(parsePuzzle(puzzle({ attempts: MAX_ATTEMPTS }))).not.toBeNull();
    expect(parsePuzzle(puzzle({ attempts: MAX_ATTEMPTS + 1 }))).toBeNull();
    expect(parsePuzzle(puzzle({ attempts: -1 }))).toBeNull();
    expect(parsePuzzle(puzzle({ attempts: "3" }))).toBeNull();
    expect(parsePuzzle(puzzle({ attempts: 1.5 }))).toBeNull();
  });
  it("a puzzle's quest step is a whole number from 1", () => {
    const at = (step: unknown) =>
      parsePuzzle(puzzle({ quest: { id: "q1", step } }));
    expect(at(1)).not.toBeNull();
    expect(at(0)).toBeNull();
    expect(at(-2)).toBeNull();
    expect(at("1")).toBeNull();
    expect(at(1.5)).toBeNull();
  });
  it("a pack's encounter chance is from 0 to the cap and its hours from 1 to 24", () => {
    const withEnc = (encounters: Record<string, unknown>) =>
      validatePack({ ...DEFAULT_PACK, encounters }).ok;
    expect(withEnc({ chance: 0 })).toBe(true);
    expect(withEnc({ chance: MAX_ENCOUNTER_CHANCE })).toBe(true);
    expect(withEnc({ chance: -1 })).toBe(false);
    expect(withEnc({ chance: MAX_ENCOUNTER_CHANCE + 1 })).toBe(false);
    expect(withEnc({ chance: "5" })).toBe(false);
    expect(withEnc({ hours: 1 })).toBe(true);
    expect(withEnc({ hours: 24 })).toBe(true);
    expect(withEnc({ hours: 0 })).toBe(false);
    expect(withEnc({ hours: 25 })).toBe(false);
    expect(withEnc({ hours: "2" })).toBe(false);
  });
  it("a sight's undoes is a whole number above 0, its fight count from 0", () => {
    const sight = (over: Record<string, unknown>) => ({
      command: "roll",
      line: null,
      names: [],
      visits: [],
      rolls: [],
      keys: [],
      held: [],
      ...over,
    });
    const base = isSight(sight({}));
    expect(isSight(sight({ undoes: 3 }))).toBe(base);
    expect(isSight(sight({ undoes: 0 }))).toBe(false);
    expect(isSight(sight({ undoes: "3" }))).toBe(false);
    expect(isSight(sight({ fight: { round: 0, turns: 0 } }))).toBe(base);
    expect(isSight(sight({ fight: { round: -1, turns: 0 } }))).toBe(false);
    expect(isSight(sight({ fight: { round: "1", turns: 0 } }))).toBe(false);
  });
  it("an index entry's stamp size is a whole number from 0", () => {
    const made = "test";
    const path = "npcs/rat.md";
    const text = (size: unknown) => {
      const body = JSON.stringify([
        {
          path,
          hash: sha256Hex(path),
          stamp: { size, mtime: "1", ctime: "2", ino: "3" },
          header: null,
        },
      ]);
      const head = {
        bardo: "index",
        v: 1,
        made,
        shard: shardOf(path),
        sum: sha256Hex(body),
      };
      return `${JSON.stringify(head)}\n${body}\n`;
    };
    const read = (size: unknown) =>
      parseShard(text(size), shardOf(path), sha256Hex, made);
    expect(read(0)).not.toBeNull();
    expect(read(-1)).toBeNull();
    expect(read("0")).toBeNull();
  });
});

describe("a fight's hits and exits", () => {
  const fight: Fight = {
    started: 2,
    startedAt: 0,
    round: 1,
    current: 0,
    turns: 0,
    order: [
      { id: "wren", init: null, left: null, side: "party" },
      { id: "rat", init: null, left: null, side: "vermin" },
    ],
  };
  const hit = (
    seq: number,
    self: string | null,
    who: string,
  ): FightEffects => ({
    seq,
    gm: false,
    self,
    sides: ["wren", "rat"],
    applied: [
      {
        kind: "counter",
        band: "hit",
        who,
        effect: "hit",
        counter: "hp",
        roll: null,
        amount: -2,
        before: 5,
        after: 3,
        secret: false,
        party: false,
        setValue: false,
      },
    ],
  });
  it("counts only checks after the start, by one combatant on another", () => {
    const got = hitsOf(fight, [
      hit(2, "wren", "rat"),
      hit(3, "wren", "rat"),
      hit(4, null, "rat"),
      hit(5, "tam", "rat"),
      hit(6, "wren", "tam"),
      hit(7, "wren", "wren"),
    ]);
    expect(got.map((h) => [h.from, h.to])).toEqual([["wren", "rat"]]);
  });
  it("counts no check whose event number is not a number", () => {
    expect(hitsOf(fight, [hit(Number.NaN, "wren", "rat")])).toEqual([]);
  });
  it("reads a roll's defeats as taking a combatant out", () => {
    const line = (effects: unknown): EventLine => ({
      v: 1,
      seq: 5,
      id: "ev-5",
      ts: "",
      minute: 0,
      command: "roll",
      summary: "",
      data: { effects },
      files: [],
      rolls: [],
      undoes: null,
      undoable: true,
    });
    const nothing = { sight: () => null };
    const went = (effects: unknown, id: string) =>
      sawGoOut([line(effects)], 1, ":party", ["wren"], nothing)(id);
    expect(went({ defeated: ["rat"] }, "rat")).toBe(false);
    expect(went({ defeated: ["rat"] }, "wren")).toBe(true);
    expect(went({ defeated: "rat" }, "rat")).toBe(true);
    expect(went("rat", "rat")).toBe(true);
    expect(went(null, "rat")).toBe(true);
  });
});
