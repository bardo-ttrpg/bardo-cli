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
  // wholeWords sorts keys longest first: the longer key wins a match that the shorter is the start
  // of. Written as the names are, main's matching hides them first, so the variant matcher is
  // shown with accented spellings (issue #68).
  const names = [
    '---\nbardo: npc\nid: ida\nname: "Ida"\nshown_as: "⟦0⟧"\n---\n',
    '---\nbardo: npc\nid: ida-vane\nname: "Ida Vane"\nshown_as: "⟦1⟧"\n---\n',
  ];
  for (const [what, order] of [
    ["the short name first", names],
    ["the long name first", [...names].reverse()],
  ] as const)
    it(`Ída Váne reads as Ida Vane, ${what}`, () => {
      const lens = party(...order);
      expect(lens.redact("Ída Váne came.")).toBe("⟦1⟧ came.");
    });
  it("a variant of the shorter name alone is hidden too", () => {
    const lens = party(...names);
    expect(lens.redact("Ída came.")).toBe(`${HIDDEN} came.`);
  });
});

describe("a name next to a name that differs by a look-alike letter", () => {
  // a Greek nu may be an n or a v (TWO_WAY): a text word that reads as two hidden names of
  // different entities is [hidden], not either one's shown-as; one that reads as only one of them
  // is that one, even where a third, longer name begins with the letters of the other.
  const nina =
    '---\nbardo: npc\nid: nina\nname: "Nina"\nshown_as: "⟦0⟧"\n---\n';
  const vina =
    '---\nbardo: npc\nid: vina\nname: "Vina"\nshown_as: "⟦1⟧"\n---\n';
  const vinas =
    '---\nbardo: npc\nid: vinas\nname: "Vinas"\nshown_as: "⟦2⟧"\n---\n';
  it("reads as both Nina and Vina: hidden", () => {
    expect(party(nina, vina).redact("\u039dina came.")).toBe(`${HIDDEN} came.`);
  });
  it("reads as Nina, and Vinas is another word: Nina's shown-as", () => {
    expect(party(nina, vinas).redact("\u039dina came.")).toBe("⟦0⟧ came.");
  });
});

describe("a one-letter key and a longer key", () => {
  const x = '---\nbardo: npc\nid: x\nname: "X"\nshown_as: "⟦0⟧"\n---\n';
  const ab = '---\nbardo: npc\nid: ab\nname: "AB"\nshown_as: "⟦1⟧"\n---\n';
  it("a full-width one-letter name is found, beside a longer one", () => {
    const lens = party(x, ab);
    expect(lens.redact("\uff38 and \uff21\uff22 came.")).toBe(
      "⟦0⟧ and ⟦1⟧ came.",
    );
  });
  it("a full-width one-letter name alone", () => {
    expect(party(x).redact("\uff38 came.")).toBe("⟦0⟧ came.");
  });
  it("a full-width two-letter name alone", () => {
    expect(party(ab).redact("\uff21\uff22 came.")).toBe("⟦1⟧ came.");
  });
});

describe("a name in a script that writes no space: the recap check (unspaced) and player views", () => {
  // main's matching reads the names as written first, so the variant matcher is shown with
  // spellings main does not know: full-width Latin letters and half-width katakana.
  const unspaced = { unspaced: true } as const;
  const named = (id: string, name: string, shown: string) =>
    party(
      `---\nbardo: npc\nid: ${id}\nname: "${name}"\nshown_as: "${shown}"\n---\n`,
    );
  const taro = named("taro", "タロ", "⟦0⟧");
  const ta = named("ta", "タ", "⟦1⟧");
  const ideWide = named("ide", "Ide", "⟦2⟧");
  it("a name of two characters next to a particle is a word", () => {
    expect(taro.redact("ﾀﾛを見た", unspaced)).toBe("⟦0⟧を見た");
    expect(taro.redact("見たﾀﾛ", unspaced)).toBe("見た⟦0⟧");
  });
  // an accepted leak, SECURITY.md "A name inside text of a script without spaces shows in player
  // views": only the recap check reads past word edges there
  it("player views keep word edges, so a name a particle follows shows (accepted)", () => {
    expect(taro.redact("ﾀﾛを見た")).toBe("ﾀﾛを見た");
  });
  // the unspaced reading is for names of two characters or more (RedactOptions.unspaced): a
  // one-character name beside a particle is not refused, by design
  it("a one-character name keeps its word edges even in the recap check (by design)", () => {
    expect(ta.redact("ﾀを見た", unspaced)).toBe("ﾀを見た");
    expect(ta.redact("ﾀ を見た", unspaced)).toBe("⟦1⟧ を見た");
  });
  it("a Latin name's edge stays where the letter beside it is no such script's", () => {
    expect(ideWide.redact("안녕 Ｉｄｅａｓ", unspaced)).toBe("안녕 Ｉｄｅａｓ");
    expect(ideWide.redact("만났다 xＩｄｅ", unspaced)).toBe("만났다 xＩｄｅ");
  });
  it("a Latin name beside a Hangul particle is a word", () => {
    expect(ideWide.redact("Ｉｄｅ를 만났다", unspaced)).toBe("⟦2⟧를 만났다");
    expect(ideWide.redact("만났다Ｉｄｅ", unspaced)).toBe("만났다⟦2⟧");
  });
  it("a one-character and a longer name are both found in one text", () => {
    const both = party(
      '---\nbardo: npc\nid: taro\nname: "タロ"\nshown_as: "⟦0⟧"\n---\n',
      '---\nbardo: npc\nid: ta\nname: "タ"\nshown_as: "⟦1⟧"\n---\n',
    );
    expect(both.redact("ﾀﾛを ﾀ を見た", unspaced)).toBe("⟦0⟧を ⟦1⟧ を見た");
  });
  // hasWord reads word edges as player views do: a secret a particle follows is no match
  it("hasWord keeps word edges in Hangul too", () => {
    expect(hasWord("지수를 만났다", "지수")).toBe(false);
    expect(hasWord("지수 만났다", "지수")).toBe(true);
  });
});

describe("an empty key is ignored", () => {
  // hasWord returns false when key(term) is empty: an empty key is no word
  it("hasWord('x', '') is false", () => {
    expect(hasWord("x", "")).toBe(false);
  });
});

describe("a key written with marks only", () => {
  // LEGACY_KEY: a key of nothing but marks and invisible characters is no fold; it is searched
  // for as written (Words.legacy). A party lens redacts it as written.
  it("a marks-only key is found as written", () => {
    const marks = party(
      '---\nbardo: npc\nid: m\nname: "\u0301"\nshown_as: "⟦0⟧"\n---\n',
    );
    // the name is nothing but a combining mark: key is the written form, found by the legacy path
    expect(marks.redact("\u0301")).toBe("⟦0⟧");
  });
});
