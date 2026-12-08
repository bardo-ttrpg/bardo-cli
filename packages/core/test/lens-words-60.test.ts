// Mutation tests (#60) for wholeWords, the matcher of hidden names and secret words:
// which keys it finds, longest first, and the spellings a match may read as.
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { HIDDEN, hasWord, makeLens } from "../src/views/lens.ts";
import type { Entity } from "../src/world.ts";

const entity = (text: string): Entity => {
  const { header, body } = parseEntityFile(text);
  if (!header) throw new Error("no header");
  return { path: `${header.kind}s/${header.id}.md`, header, body };
};
const world = (...texts: string[]) =>
  new Map(
    texts.map((t) => {
      const e = entity(t);
      return [e.header.id, e] as const;
    }),
  );
const config = { ...defaultConfig("T"), party: ["wren"] };
const party = (...texts: string[]) =>
  makeLens(
    { kind: "party" },
    { config, entities: world(...texts), claims: [] },
  );

const PILGRIM = "a hooded pilgrim";
const ide = party(
  '---\nbardo: npc\nid: pilgrim\nname: "Ide"\nshown_as: "a hooded pilgrim"\n---\n',
);

describe("a hidden name found as a whole word, not inside a longer word", () => {
  // issue #68: a variant a reader cannot tell from the name is hidden as a whole word; a longer
  // word that holds the name's letters is left alone (the word's own edge, AFTER).
  it("Ide is found as a whole word", () => {
    expect(hasWord("Ide", "Ide")).toBe(true);
    expect(hasWord("Ide came.", "Ide")).toBe(true);
  });
  it("Ide in Ideas is no match", () => {
    // "Ideas" is a longer word: the name's letters are inside it, so its edge is not a word's edge
    expect(hasWord("Ideas", "Ide")).toBe(false);
    expect(ide.redact("Ideas came.")).toBe("Ideas came.");
  });
});

describe("of two hidden names where one is the start of the other", () => {
  // wholeWords sorts keys longest first (line 265): the longer key wins a match that one is the
  // start of, so a name written as the longer one is hidden as that one, not as the shorter.
  it("Ida Vane wins over Ida", () => {
    const ida = party(
      '---\nbardo: npc\nid: ida\nname: "Ida"\nshown_as: "⟦0⟧"\n---\n',
      '---\nbardo: npc\nid: ida-vane\nname: "Ida Vane"\nshown_as: "⟦1⟧"\n---\n',
    );
    // the longer name is a whole word at the start of the shorter's text
    expect(hasWord("Ida Vane", "Ida")).toBe(true);
    // the longer name wins: redact hides "Ida Vane" as its shown-as, not "Ida" as ⟦0⟧
    expect(ida.redact("Ida Vane came.")).toBe("⟦1⟧ came.");
  });
});

describe("a one-letter key and a two-letter key", () => {
  // the code treats keys of one letter apart (the "short" list, line 296): a one-letter key is
  // matched with its own edge, a two-letter key with the long list (line 295).
  it("a one-letter key is found", () => {
    const one = party(
      '---\nbardo: npc\nid: x\nname: "X"\nshown_as: "⟦0⟧"\n---\n',
    );
    expect(hasWord("X", "X")).toBe(true);
    expect(one.redact("X came.")).toBe("⟦0⟧ came.");
  });
  it("a two-letter key is found", () => {
    const two = party(
      '---\nbardo: npc\nid: ab\nname: "AB"\nshown_as: "⟦0⟧"\n---\n',
    );
    expect(hasWord("AB", "AB")).toBe(true);
    expect(two.redact("AB came.")).toBe("⟦0⟧ came.");
  });
});

describe("an empty key is ignored", () => {
  // hasWord returns false when key(term) === "" (line 375): an empty key is no word.
  it("hasWord('x', '') is false", () => {
    expect(hasWord("x", "")).toBe(false);
  });
});

describe("a key written with marks only", () => {
  // LEGACY_KEY (line 231): a key of nothing but marks and invisible characters is no fold; it is
  // searched for as written (Words.legacy, line 267-274). A party lens redacts it as written.
  it("a marks-only key is found as written", () => {
    const marks = party(
      '---\nbardo: npc\nid: m\nname: "\u0301"\nshown_as: "⟦0⟧"\n---\n',
    );
    // the name is nothing but a combining mark: key is the written form, found by the legacy path
    expect(marks.redact("\u0301")).toBe("⟦0⟧");
  });
});
