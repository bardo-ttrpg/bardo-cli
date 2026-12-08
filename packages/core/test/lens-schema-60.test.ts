// Mutation tests (#60) for the output schema's redaction: which field kind a string sits in,
// and how redactDeep, markData and redactKeys walk a value.
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import {
  fieldKind,
  makeLens,
  markData,
  redactDeep,
  redactKeys,
} from "../src/views/lens.ts";
import type { Entity } from "../src/world.ts";

const entity = (text: string): Entity => {
  const { header, body } = parseEntityFile(text);
  if (!header) throw new Error("no header");
  return { path: `npcs/${header.id}.md`, header, body };
};
const world = (...texts: string[]) =>
  new Map(
    texts.map((t) => {
      const e = entity(t);
      return [e.header.id, e] as const;
    }),
  );
const config = { ...defaultConfig("T"), party: ["wren"] };
const WREN = '---\nbardo: character\nid: wren\nname: "Wren"\n---\n';
const IDE =
  '---\nbardo: npc\nid: pilgrim\nname: "Sister Ide"\nshown_as: "a hooded pilgrim"\nsecret:\n  code: 4242\n  word: "black-sigil"\n---\n';
const party = (entities: Map<string, Entity>) =>
  makeLens({ kind: "party" }, { config, entities, claims: [] });

describe("fieldKind", () => {
  it("a top-level string is campaign; a fixed field is fixed", () => {
    expect(fieldKind(null, "Sister Ide")).toBe("campaign");
    expect(fieldKind("kind", "Sister Ide")).toBe("fixed");
    expect(fieldKind("status", "x")).toBe("fixed");
  });

  it("a bookkeeping field is bookkeeping only when its value has Bardo's shape", () => {
    expect(fieldKind("id", "ev-12")).toBe("bookkeeping");
    expect(fieldKind("event", "r-3-1")).toBe("bookkeeping");
    expect(fieldKind("ts", "2026-01-02T03:04:05Z")).toBe("bookkeeping");
    expect(fieldKind("path", "sessions/2026-01-02.md")).toBe("bookkeeping");
    expect(fieldKind("id", "Sister Ide")).toBe("campaign");
    expect(fieldKind("name", "ev-12")).toBe("campaign");
  });

  it("a clock's text is bookkeeping; anything else that looks like one is not", () => {
    expect(
      fieldKind("text", "day 2, 08:00", { minute: 480, text: "day 2, 08:00" }),
    ).toBe("bookkeeping");
    expect(
      fieldKind("text", "day 2, 08:00", {
        minute: 480,
        text: "day 2, 08:00",
        day: 2,
      }),
    ).toBe("bookkeeping");
    expect(fieldKind("text", "x", null)).toBe("campaign");
    expect(fieldKind("text", "x")).toBe("campaign");
    expect(fieldKind("text", "x", {})).toBe("campaign");
    expect(fieldKind("text", "x", { day: 2 })).toBe("campaign");
    expect(fieldKind("text", "x", { text: "x" })).toBe("campaign");
    expect(fieldKind("text", "x", { minute: "480", text: "x" })).toBe(
      "campaign",
    );
    expect(fieldKind("text", "x", { minute: 480, text: 5 })).toBe("campaign");
    expect(fieldKind("text", "x", { minute: 480 })).toBe("campaign");
    expect(fieldKind("text", "x", { minute: 480, text: "x", note: "y" })).toBe(
      "campaign",
    );
    expect(fieldKind("name", "x", { minute: 480, text: "x" })).toBe("campaign");
    expect(fieldKind("text", "x", { minute: 480, text: "x", "": 1 })).toBe(
      "campaign",
    );
  });
});

describe("redactDeep walks a value by the output schema", () => {
  const lens = party(world(WREN, IDE));
  const SAID = "We met Sister Ide.";
  const SHOWN = "We met a hooded pilgrim.";

  it("redacts campaign strings at any depth, in arrays, and leaves fixed fields", () => {
    expect(lens.redact(SAID)).toBe(SHOWN);
    expect(redactDeep(lens, SAID)).toBe(SHOWN);
    expect(redactDeep(lens, { name: SAID })).toEqual({ name: SHOWN });
    expect(redactDeep(lens, { kind: SAID })).toEqual({ kind: SAID });
    expect(redactDeep(lens, { list: [SAID, SAID] })).toEqual({
      list: [SHOWN, SHOWN],
    });
    expect(redactDeep(lens, { a: { b: SAID } })).toEqual({ a: { b: SHOWN } });
    expect(redactDeep(lens, { a: [{ b: SAID }] })).toEqual({
      a: [{ b: SHOWN }],
    });
  });

  it("an entry of a campaign map is campaign whatever its key", () => {
    expect(redactDeep(lens, { facts: { kind: SAID } })).toEqual({
      facts: { kind: SHOWN },
    });
    expect(redactDeep(lens, { secret: { status: SAID } })).toEqual({
      secret: { status: SHOWN },
    });
    expect(redactDeep(lens, { other: { kind: SAID } })).toEqual({
      other: { kind: SAID },
    });
  });

  // 4242 is Sister Ide's secret code: a number is never hidden by its value (#67)
  it("keeps numbers, booleans and null as they are", () => {
    expect(
      redactDeep(lens, { n: 4242, b: true, z: null, counts: { seq: 3 } }),
    ).toEqual({
      n: 4242,
      b: true,
      z: null,
      counts: { seq: 3 },
    });
  });

  it("leaves the GM view's value as it is", () => {
    const gm = makeLens(
      { kind: "gm" },
      { config, entities: world(WREN, IDE), claims: [] },
    );
    expect(redactDeep(gm, { name: SAID })).toEqual({ name: SAID });
  });

  it("a hidden name written in digits stays in Bardo's own ids and a clock's text", () => {
    const n1984 = party(
      world(
        WREN,
        '---\nbardo: npc\nid: tower\nname: "1984"\nshown_as: "a stranger"\n---\n',
      ),
    );
    // r-1984 is roll 1984, not the name: redacting it would only break the id
    expect(
      redactDeep(n1984, {
        id: "r-1984",
        event: "ev-1984",
        note: "r-1984",
        clock: { minute: 480, text: "day 1984-1" },
        notClock: { minute: "480", text: "day 1984-1" },
      }),
    ).toEqual({
      id: "r-1984",
      event: "ev-1984",
      note: "r-a stranger",
      clock: { minute: 480, text: "day 1984-1" },
      notClock: { minute: "480", text: "day a stranger-1" },
    });
  });
});

describe("markData", () => {
  it("wraps campaign strings and campaign map keys, never fixed fields or empty strings", () => {
    expect(
      markData({ kind: "x", name: "y", empty: "", n: 3 }, "<", ">"),
    ).toEqual({
      kind: "x",
      name: "<y>",
      empty: "",
      n: 3,
    });
    expect(markData({ facts: { mood: "calm" } }, "<", ">")).toEqual({
      facts: { "<mood>": "<calm>" },
    });
    expect(markData({ other: { mood: "calm" } }, "<", ">")).toEqual({
      other: { mood: "<calm>" },
    });
    expect(markData(["a", ""], "<", ">")).toEqual(["<a>", ""]);
  });
});

describe("redactKeys", () => {
  const lens = party(world(WREN, IDE));

  it("keys that redact alike merge: numbers sum, else the first value stays", () => {
    expect(
      redactKeys(lens, { "Sister Ide": 2, "a hooded pilgrim": 3 }),
    ).toEqual({
      "a hooded pilgrim": 5,
    });
    expect(
      redactKeys(lens, { "Sister Ide": "x", "a hooded pilgrim": "y" }),
    ).toEqual({
      "a hooded pilgrim": "x",
    });
    expect(
      redactKeys(lens, { "Sister Ide": 2, "a hooded pilgrim": "y" }),
    ).toEqual({
      "a hooded pilgrim": 2,
    });
    expect(
      redactKeys(lens, { "Sister Ide": "x", "a hooded pilgrim": 3 }),
    ).toEqual({
      "a hooded pilgrim": "x",
    });
    expect(redactKeys(lens, { calm: 1 })).toEqual({ calm: 1 });
  });

  it("the GM view keeps every key, in a new object", () => {
    const gm = makeLens(
      { kind: "gm" },
      { config, entities: world(WREN, IDE), claims: [] },
    );
    const rec = { "Sister Ide": 2 };
    const out = redactKeys(gm, rec);
    expect(out).toEqual({ "Sister Ide": 2 });
    expect(out).not.toBe(rec);
  });
});
