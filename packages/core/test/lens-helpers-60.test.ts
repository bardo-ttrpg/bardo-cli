// Mutation tests (#60) for lens.ts's name and secret helpers: marks beside a match, a name's
// words, shown_as that holds a name, secret tokens, protection and name clashes.
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import {
  type Claim,
  nameStamp,
  secretFact,
} from "../src/knowledge/knowledge.ts";
import {
  HIDDEN,
  idRevealsName,
  isProtected,
  makeLens,
  nameClashes,
  nameInShownAs,
  nameWords,
  normalProtected,
  type Protected,
  protectedOf,
  shownAsHoldsOtherName,
} from "../src/views/lens.ts";
import type { Entity } from "../src/world.ts";

const header = (text: string) => {
  const { header: h } = parseEntityFile(text);
  if (!h) throw new Error("no header");
  return h;
};
const entity = (text: string): Entity => {
  const { header: h, body } = parseEntityFile(text);
  if (!h) throw new Error("no header");
  return { path: `npcs/${h.id}.md`, header: h, body };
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
const THUG =
  '---\nbardo: npc\nid: scarred-thug\nname: "Thug"\nshown_as: "a scarred thug"\n---\n';
const IDE =
  '---\nbardo: npc\nid: pilgrim\nname: "Sister Ide"\nshown_as: "a hooded pilgrim"\nsecret:\n  code: 4242\n  word: "black-sigil"\n---\n';
const npc = (id: string, name: string, shownAs?: string) =>
  `---\nbardo: npc\nid: ${id}\nname: "${name}"\n${shownAs === undefined ? "" : `shown_as: "${shownAs}"\n`}---\n`;
const lensOf = (
  entities: Map<string, Entity>,
  claims: readonly Claim[] = [],
  retired: readonly Protected[] = [],
) => makeLens({ kind: "party" }, { config, entities, claims, retired });
const told = (entityId: string, key: string, value: string): Claim => ({
  id: `k_${entityId}_${key}`,
  holder: "wren",
  about: { kind: "fact", id: secretFact(entityId, key) },
  mode: "told",
  aware: true,
  state: "active",
  source: { kind: "event", ref: "ev-1" },
  sourceRevision: 1,
  at: 1,
  secret: true,
  valued: nameStamp(value),
});

describe("a name's words (nameWords, issue #66)", () => {
  it("lists the capital, long, non-protocol words of a two-word name", () => {
    expect(nameWords("Mara Vell")).toEqual(["Mara", "Vell"]);
  });
  it("returns nothing for a single-word name", () => {
    expect(nameWords("Mara")).toEqual([]);
  });
  it("drops a word that is Bardo's own output (a protocol word)", () => {
    expect(nameWords("The Mule")).toEqual(["Mule"]);
    expect(nameWords("Oda of the Road")).toEqual(["Oda"]);
  });
  it("drops a word shorter than MIN_REDACTED", () => {
    expect(nameWords("I Vell")).toEqual(["Vell"]);
  });
  it("keeps only words that begin with a capital", () => {
    expect(nameWords("Mara vell")).toEqual(["Mara"]);
    expect(nameWords("aBc XyZ")).toEqual(["XyZ"]);
  });
});

describe("an id that gives away the hidden name (idRevealsName, review r3 F5)", () => {
  it("is false when there is no shown_as to hide behind", () => {
    expect(idRevealsName({ id: "sister-ide", name: "Sister Ide" })).toBe(false);
  });
  it("is true when the id holds a word of the name that the shown_as does not", () => {
    for (const id of ["sister-ide", "sister_ide", "the-ide"])
      expect(
        idRevealsName({ id, name: "Sister Ide", shownAs: "a hooded pilgrim" }),
      ).toBe(true);
  });
  it("is true when the id holds an alias's word", () => {
    expect(
      idRevealsName({
        id: "gran",
        name: "Oda",
        aliases: ["Gran"],
        shownAs: "a stranger",
      }),
    ).toBe(true);
  });
  it("is false when the shown_as already holds that word", () => {
    expect(
      idRevealsName({
        id: "scarred-thug",
        name: "Thug",
        shownAs: "a scarred thug",
      }),
    ).toBe(false);
  });
  it("is true for a word of the name beside an article, false for an article alone", () => {
    expect(
      idRevealsName({
        id: "the-hooded",
        name: "The Hooded",
        shownAs: "a pilgrim",
      }),
    ).toBe(true);
    expect(idRevealsName({ id: "the", name: "The", shownAs: "a path" })).toBe(
      false,
    );
  });
  it("is false for an empty part of an id when the name has no words", () => {
    expect(
      idRevealsName({ id: "x--y", name: "!!!", shownAs: "a stranger" }),
    ).toBe(false);
  });
});

describe("a shown_as that holds the hidden name (nameInShownAs, playtest finding 10a)", () => {
  it("is false when there is no shown_as", () => {
    expect(nameInShownAs({ name: "Oda" })).toBe(false);
  });
  it("is true when the shown_as holds the name as a whole word", () => {
    expect(nameInShownAs({ name: "Oda", shownAs: "the innkeeper Oda" })).toBe(
      true,
    );
  });
  it("is true when it holds the name without its leading article", () => {
    expect(
      nameInShownAs({ name: "The Hollow", shownAs: "a dark hollow" }),
    ).toBe(true);
  });
  it("is true when only an alias is held", () => {
    expect(
      nameInShownAs({ name: "Oda", aliases: ["Gran"], shownAs: "old Gran" }),
    ).toBe(true);
  });
  it("is true when a word of the name is written as a name in the shown_as", () => {
    expect(
      nameInShownAs({ name: "Tamsin Hale", shownAs: "a woman named Tamsin" }),
    ).toBe(true);
  });
  it("is false when it holds the word of a name only in lower case", () => {
    expect(
      nameInShownAs({ name: "Tamsin Hale", shownAs: "a hale old woman" }),
    ).toBe(false);
  });
  it("is true when it holds a name with an inner article, as written", () => {
    expect(
      nameInShownAs({
        name: "wake the dead",
        shownAs: "a wake the dead rider",
      }),
    ).toBe(true);
  });
  it("is false when it holds only the tail of a name that has an inner article", () => {
    expect(
      nameInShownAs({ name: "Athena the wise", shownAs: "the wise one" }),
    ).toBe(false);
  });
  it("is false for a name that is only an article", () => {
    expect(nameInShownAs({ name: "The", shownAs: "a stranger" })).toBe(false);
  });
});

describe("a disguise that holds another's hidden name (shownAsHoldsOtherName, review m2 r2 R2)", () => {
  const a = { id: "a", name: "A", shownAs: "a man called Bee" };
  const b = { id: "b", name: "Bee", shownAs: "a beggar" };
  it("is true when a's shown_as holds b's hidden name", () => {
    expect(shownAsHoldsOtherName(a, b)).toBe(true);
  });
  it("is true for b's alias, and for b's name without its article", () => {
    expect(
      shownAsHoldsOtherName(a, { ...b, name: "Other", aliases: ["Bee"] }),
    ).toBe(true);
    expect(shownAsHoldsOtherName(a, { ...b, name: "The Bee" })).toBe(true);
  });
  it("is false when a has no shown_as", () => {
    expect(shownAsHoldsOtherName({ id: "a", name: "Bee" }, b)).toBe(false);
  });
  it("is false when b hides nothing (it has no shown_as)", () => {
    expect(shownAsHoldsOtherName(a, { id: "b", name: "Bee" })).toBe(false);
  });
  it("is false for one entity against itself", () => {
    expect(shownAsHoldsOtherName(a, { ...b, id: "a" })).toBe(false);
  });
  it("is false when the shown_as holds no hidden name", () => {
    expect(shownAsHoldsOtherName({ ...a, shownAs: "a hooded figure" }, b)).toBe(
      false,
    );
  });
  it("is false for a name that is only an article", () => {
    expect(shownAsHoldsOtherName(a, { ...b, name: "The" })).toBe(false);
  });
});

describe("a header's protection (protectedOf, review r3 F3)", () => {
  it("keeps the hidden names, shown_as and searchable secrets of an entity that hides", () => {
    expect(protectedOf(header(IDE))).toStrictEqual({
      id: "pilgrim",
      names: ["Sister Ide"],
      shownAs: "a hooded pilgrim",
      secrets: ["black-sigil"],
    });
  });
  it("keeps an alias among the names it hides", () => {
    const h = header(
      '---\nbardo: npc\nid: r\nname: "Yan"\naliases: ["Quo"]\nshown_as: "a rider"\n---\n',
    );
    expect(protectedOf(h)?.names).toEqual(["Yan", "Quo"]);
  });
  it("keeps a secret value of an entity that does not hide behind shown_as, but not its name", () => {
    const h = header(
      '---\nbardo: npc\nid: scholar\nname: "Scholar"\naliases: ["Sage"]\nsecret:\n  word: "black-sigil"\n---\n',
    );
    expect(protectedOf(h)).toStrictEqual({
      id: "scholar",
      names: [],
      secrets: ["black-sigil"],
    });
  });
  it("keeps the name and shown_as of an entity that hides but has no secret", () => {
    expect(protectedOf(header(THUG))).toStrictEqual({
      id: "scarred-thug",
      names: ["Thug"],
      shownAs: "a scarred thug",
      secrets: [],
    });
  });
  it("returns null for an entity with nothing to hide", () => {
    expect(protectedOf(header(WREN))).toBeNull();
  });
  it("works out a frozen header once, as a store hands it out", () => {
    const h = Object.freeze(header(IDE));
    const first = protectedOf(h);
    expect(first?.names).toEqual(["Sister Ide"]);
    expect(protectedOf(h)).toBe(first);
  });
  it("works out an unfrozen header again, as it may have changed", () => {
    const h = { ...header(IDE) };
    expect(protectedOf(h)?.shownAs).toBe("a hooded pilgrim");
    h.shownAs = "a veiled pilgrim";
    expect(protectedOf(h)?.shownAs).toBe("a veiled pilgrim");
  });
});

describe("a protection normalized the way output is sanitized (normalProtected, review m2 r4 F2)", () => {
  const p: Protected = {
    id: "pilgrim",
    names: ["Sister Ide"],
    shownAs: "a hooded pilgrim",
    secrets: ["black-sigil"],
  };
  it("keeps a well-formed protection as it is, and the entity it never stood apart from", () => {
    expect(normalProtected(p)).toStrictEqual(p);
    expect(normalProtected({ ...p, of: "pilgrim-e1" })).toStrictEqual({
      id: "pilgrim",
      of: "pilgrim-e1",
      names: ["Sister Ide"],
      shownAs: "a hooded pilgrim",
      secrets: ["black-sigil"],
    });
  });
  it("drops a secret that is not searchable, and a repeated one", () => {
    expect(
      normalProtected({ ...p, secrets: ["4242", "black-sigil", "black-sigil"] })
        ?.secrets,
    ).toEqual(["black-sigil"]);
  });
  it("strips control and invisible characters from names, shown_as and secrets", () => {
    expect(
      normalProtected({
        id: "pilgrim",
        names: ["Sis\u200bter Ide", "I\u00adde"],
        shownAs: "a hooded\u202e pilgrim",
        secrets: ["black\u200b-sigil"],
      }),
    ).toStrictEqual({
      id: "pilgrim",
      names: ["Sister Ide", "Ide"],
      shownAs: "a hooded pilgrim",
      secrets: ["black-sigil"],
    });
  });
  it("drops a name that is empty once normalized", () => {
    expect(
      normalProtected({ ...p, names: ["Sister Ide", " ", "\u200b"] })?.names,
    ).toEqual(["Sister Ide"]);
  });
  it("returns null when nothing is left to hide", () => {
    expect(normalProtected({ id: "wren", names: [], secrets: [] })).toBeNull();
    expect(
      normalProtected({ id: "wren", names: ["Wren"], secrets: ["4242"] }),
    ).toBeNull();
  });
  it("reads a shown_as blank once normalized as none, so it hides no name (entityFile.ts refuses a blank shown_as)", () => {
    for (const shownAs of ["   ", "\u200b\u00ad"]) {
      expect(
        normalProtected({ id: "a", names: ["Ide"], shownAs, secrets: [] }),
      ).toBeNull();
      expect(
        normalProtected({
          id: "a",
          names: ["Ide"],
          shownAs,
          secrets: ["black-sigil"],
        }),
      ).toStrictEqual({ id: "a", names: [], secrets: ["black-sigil"] });
    }
  });
  it("keeps no names for an entity that does not hide behind a shown_as", () => {
    expect(
      normalProtected({ id: "a", names: ["Ide"], secrets: ["black-sigil"] }),
    ).toStrictEqual({ id: "a", names: [], secrets: ["black-sigil"] });
  });
});

describe("a Protected entry read back from the event log (isProtected)", () => {
  it("accepts a well-formed Protected, with or without a shown_as", () => {
    expect(
      isProtected({
        id: "pilgrim",
        names: ["Sister Ide"],
        shownAs: "a hooded pilgrim",
        secrets: ["black-sigil"],
      }),
    ).toBe(true);
    expect(isProtected({ id: "wren", names: [], secrets: [] })).toBe(true);
  });
  it("refuses what is not one", () => {
    expect(isProtected(null)).toBe(false);
    expect(isProtected({ names: [], secrets: [] })).toBe(false);
    expect(isProtected({ id: "p", names: "Ide", secrets: [] })).toBe(false);
    expect(isProtected({ id: "p", names: [], secrets: "black-sigil" })).toBe(
      false,
    );
    expect(isProtected({ id: "p", names: [], shownAs: 42, secrets: [] })).toBe(
      false,
    );
  });
});

describe("the checker of hidden names against the campaign (nameClashes, issue #66)", () => {
  const check = (
    hidden: string,
    others: readonly string[] = [],
    texts: readonly string[] = [],
  ) => {
    const h = header(hidden);
    return nameClashes([h, ...others.map(header)], texts)(h);
  };
  it("warns HIDDEN_NAME_SHARED when two entities hide behind the same name", () => {
    const a = header(npc("hooded-pilgrim", "Ide", "a hooded pilgrim"));
    const b = header(npc("beggar", "Ide", "a beggar"));
    const clash = nameClashes([a, b], []);
    expect(clash(a)).toBe("HIDDEN_NAME_SHARED");
    expect(clash(b)).toBe("HIDDEN_NAME_SHARED");
  });
  it("warns HIDDEN_NAME_SHARED for one alias two entities share, and for names padded with spaces", () => {
    const other =
      '---\nbardo: npc\nid: s\nname: "Yan"\naliases: ["Quo", "Zed"]\nshown_as: "a thief"\n---\n';
    expect(check(npc("r", "Zed", "a rider"), [other])).toBe(
      "HIDDEN_NAME_SHARED",
    );
    const own =
      '---\nbardo: npc\nid: r\nname: "Yan"\naliases: ["Quo"]\nshown_as: "a rider"\n---\n';
    expect(check(own, [npc("s", "Quo", "a thief")])).toBe("HIDDEN_NAME_SHARED");
    expect(
      check(npc("r", " Ide ", "a rider"), [npc("s", "Ide", "a thief")]),
    ).toBe("HIDDEN_NAME_SHARED");
  });
  it("warns HIDDEN_NAME_COMMON, not SHARED, for a name an entity that hides nothing also holds", () => {
    expect(check(npc("r", "Quillon", "a rider"), [npc("s", "Quillon")])).toBe(
      "HIDDEN_NAME_COMMON",
    );
  });
  it("warns HIDDEN_NAME_COMMON when the hidden name is an ordinary word of the campaign's text", () => {
    expect(
      check(npc("r", "Will", "a grey stranger"), [], ["Oda will wait here."]),
    ).toBe("HIDDEN_NAME_COMMON");
    expect(
      check(npc("r", " Will ", "a grey stranger"), [], ["Oda will wait."]),
    ).toBe("HIDDEN_NAME_COMMON");
  });
  it("warns HIDDEN_NAME_COMMON when a word of the hidden name is an ordinary word", () => {
    expect(
      check(npc("r", "Mara Vell", "a rider"), [], ["a vell of mist"]),
    ).toBe("HIDDEN_NAME_COMMON");
  });
  it("warns HIDDEN_NAME_COMMON when the hidden name is another entity's name, padded or not", () => {
    expect(
      check(npc("r", "Salt", "a rider"), [
        '---\nbardo: thing\nid: crate\nname: "Salt"\n---\n',
      ]),
    ).toBe("HIDDEN_NAME_COMMON");
    expect(
      check(npc("r", "Salt", "a rider"), [
        '---\nbardo: thing\nid: crate\nname: " Salt "\n---\n',
      ]),
    ).toBe("HIDDEN_NAME_COMMON");
  });
  it("warns HIDDEN_NAME_COMMON when the hidden name is a word of another entity's id", () => {
    expect(
      check(npc("r", "Salt", "a rider"), [
        '---\nbardo: thing\nid: salt-flats\nname: "The Flats"\n---\n',
      ]),
    ).toBe("HIDDEN_NAME_COMMON");
  });
  it("warns HIDDEN_NAME_COMMON for a word the views read as the name through a two-way letter", () => {
    expect(check(npc("r", "Eva", "a rider"), [], ["a word ένα here"])).toBe(
      "HIDDEN_NAME_COMMON",
    );
  });
  it("does not count a word written with a capital as an ordinary word", () => {
    expect(
      check(npc("r", "Quillon", "a rider"), [], ["Quillon arrives at dusk."]),
    ).toBeNull();
  });
  it("returns null when there is no clash", () => {
    expect(
      check(
        npc("quiet", "Quillon", "a quiet man"),
        [WREN],
        ["The road is long."],
      ),
    ).toBeNull();
  });
  it("returns null for an entity that does not hide", () => {
    expect(check(WREN, [], ["wren wren"])).toBeNull();
    expect(check(npc("r", "Will"), [npc("s", "Will")], ["will"])).toBeNull();
  });
});

describe("a secret a viewer has learned (secretTokensOf, learnedSecrets)", () => {
  const SCHOLAR =
    '---\nbardo: npc\nid: scholar\nname: "Scholar"\nsecret:\n  word: "black-sigil"\n---\n';
  const MONK =
    '---\nbardo: npc\nid: monk\nname: "Monk"\nsecret:\n  word: "black-sigil"\n---\n';
  it("hides a secret no viewer has learned", () => {
    expect(lensOf(world(IDE)).redact("the black-sigil")).toBe(`the ${HIDDEN}`);
  });
  it("shows a secret a viewer has learned", () => {
    const lens = lensOf(world(IDE), [told("pilgrim", "word", "black-sigil")]);
    expect(lens.redact("the black-sigil")).toBe("the black-sigil");
  });
  it("hides a secret that was learned for an earlier value", () => {
    const lens = lensOf(world(IDE), [told("pilgrim", "word", "red-sigil")]);
    expect(lens.redact("the black-sigil")).toBe(`the ${HIDDEN}`);
  });
  it("leaves a number in prose shown (SECURITY.md: a number is never searched for)", () => {
    expect(lensOf(world(IDE)).redact("the code is 4242")).toBe(
      "the code is 4242",
    );
  });
  it("keeps a value hidden while another entity keeps it secret and has not told it", () => {
    const entities = world(SCHOLAR, MONK);
    expect(
      lensOf(entities, [told("monk", "word", "black-sigil")]).redact(
        "the black-sigil",
      ),
    ).toBe(`the ${HIDDEN}`);
    expect(
      lensOf(entities, [told("scholar", "word", "black-sigil")]).redact(
        "the black-sigil",
      ),
    ).toBe(`the ${HIDDEN}`);
  });
  it("shows a value that every entity keeping it secret has told", () => {
    const lens = lensOf(world(SCHOLAR, MONK), [
      told("monk", "word", "black-sigil"),
      told("scholar", "word", "black-sigil"),
    ]);
    expect(lens.redact("the black-sigil")).toBe("the black-sigil");
  });
  it("keeps a value hidden while the same entity keeps it under another key and has not told that", () => {
    const twice =
      '---\nbardo: npc\nid: scholar\nname: "Scholar"\nsecret:\n  word: "black-sigil"\n  alt: "black-sigil"\n---\n';
    expect(
      lensOf(world(twice), [told("scholar", "word", "black-sigil")]).redact(
        "the black-sigil",
      ),
    ).toBe(`the ${HIDDEN}`);
    expect(
      lensOf(world(twice), [
        told("scholar", "word", "black-sigil"),
        told("scholar", "alt", "black-sigil"),
      ]).redact("the black-sigil"),
    ).toBe("the black-sigil");
  });
  it("shows a secret the viewer has learned, though the entity also lists the value as an open fact", () => {
    const both =
      '---\nbardo: npc\nid: scholar\nname: "Scholar"\nsecret:\n  word: "black-sigil"\nfacts:\n  note: "black-sigil"\n---\n';
    expect(
      lensOf(world(both), [told("scholar", "word", "black-sigil")]).redact(
        "the black-sigil",
      ),
    ).toBe("the black-sigil");
  });
  describe("a secret revealed with bardo set --reveal is a fact now, its old protection kept", () => {
    const REVEALED =
      '---\nbardo: npc\nid: scholar\nname: "Scholar"\nfacts:\n  word: "black-sigil"\n---\n';
    const old: Protected = {
      id: "scholar",
      names: [],
      secrets: ["black-sigil"],
    };
    it("stays hidden from a viewer who has not learned the value", () => {
      expect(lensOf(world(REVEALED), [], [old]).redact("the black-sigil")).toBe(
        `the ${HIDDEN}`,
      );
    });
    it("is shown to a viewer who learned the value", () => {
      expect(
        lensOf(
          world(REVEALED),
          [told("scholar", "word", "black-sigil")],
          [old],
        ).redact("the black-sigil"),
      ).toBe("the black-sigil");
    });
    it("stays hidden when the viewer learned another value", () => {
      expect(
        lensOf(
          world(REVEALED),
          [told("scholar", "word", "red-sigil")],
          [old],
        ).redact("the black-sigil"),
      ).toBe(`the ${HIDDEN}`);
    });
    it("leaves a revealed number shown once a viewer learned it (SECURITY.md: a number is never searched for)", () => {
      const open =
        '---\nbardo: npc\nid: scholar\nname: "Scholar"\nfacts:\n  code: 4242\n---\n';
      expect(
        lensOf(world(open), [told("scholar", "code", "4242")]).redact(
          "code 4242",
        ),
      ).toBe("code 4242");
    });
    it("leaves an open fact's number in prose shown (SECURITY.md: a number is never searched for)", () => {
      const open =
        '---\nbardo: npc\nid: scholar\nname: "Scholar"\nfacts:\n  code: 4242\n---\n';
      expect(lensOf(world(open)).redact("code 4242")).toBe("code 4242");
    });
  });
});

describe("the marks beside a hidden name in a text (marksBefore, marksAfter, lens.ts comments)", () => {
  // The name is written with look-alike letters, which the variant matching reads (issue #68):
  // the marks it takes along are the ones a word's edge may lose, where a space or the text's
  // end stands beyond them. A mark left on a shown_as is no leak.
  const KAI = npc("figure", "Kai", "a hooded figure");
  const FULL = "Ｋａｉ";
  const KEYCAP = "⃣";
  const RING = "⃝";
  const STEM = "\u{1d165}";
  const lens = lensOf(world(KAI));
  it("takes the marks after the name along where a space or the end follows them", () => {
    expect(lens.redact(`${FULL}${KEYCAP} nods`)).toBe("a hooded figure nods");
    expect(lens.redact(`${FULL}${KEYCAP}`)).toBe("a hooded figure");
    expect(lens.redact(`${FULL}${KEYCAP}${RING}⃞ end`)).toBe(
      "a hooded figure end",
    );
    expect(lens.redact(`${FULL}${STEM} nods`)).toBe("a hooded figure nods");
    expect(lens.redact(`${FULL}${STEM}${KEYCAP}`)).toBe("a hooded figure");
  });
  it("leaves the marks after the name where a letter or a sign follows them", () => {
    expect(lens.redact(`${FULL}${KEYCAP}x nods`)).toBe(
      `a hooded figure${KEYCAP}x nods`,
    );
    expect(lens.redact(`${FULL}${KEYCAP}-x`)).toBe(
      `a hooded figure${KEYCAP}-x`,
    );
    expect(lens.redact(`${FULL}${KEYCAP}${RING}x`)).toBe(
      `a hooded figure${KEYCAP}${RING}x`,
    );
  });
  it("takes the marks before the name along where the text starts or a space stands before them", () => {
    expect(lens.redact(`${KEYCAP}${FULL} nods`)).toBe("a hooded figure nods");
    expect(lens.redact(`go ${KEYCAP}${FULL} nods`)).toBe(
      "go a hooded figure nods",
    );
    expect(lens.redact(`go ${RING}${KEYCAP}${FULL} nods`)).toBe(
      "go a hooded figure nods",
    );
    expect(lens.redact(`go ${STEM}${FULL} nods`)).toBe(
      "go a hooded figure nods",
    );
    expect(lens.redact(`go ${STEM}${KEYCAP}${FULL}`)).toBe(
      "go a hooded figure",
    );
  });
  it("leaves the marks before the name where they belong to a letter", () => {
    expect(lens.redact(`x${KEYCAP}${FULL} nods`)).toBe(
      `x${KEYCAP}a hooded figure nods`,
    );
    expect(lens.redact(`go${KEYCAP}${KEYCAP}${FULL}`)).toBe(
      `go${KEYCAP}${KEYCAP}a hooded figure`,
    );
  });
  it("leaves marks that a name just replaced stand before the next one", () => {
    expect(lens.redact(`${FULL}${KEYCAP}${FULL} nods`)).toBe(
      `a hooded figure${KEYCAP}a hooded figure nods`,
    );
    expect(lens.redact(`${FULL}${KEYCAP} ${KEYCAP}${FULL} nods`)).toBe(
      "a hooded figure a hooded figure nods",
    );
  });
  it("reads a known name that holds a hidden name as it is", () => {
    const l = lensOf(
      world(
        '---\nbardo: place\nid: lantern-inn\nname: "The Lantern Inn"\n---\n',
        npc("barmaid", "Inn", "a barmaid"),
      ),
    );
    expect(l.redact("We rest at The Lantern Inn")).toBe(
      "We rest at The Lantern Inn",
    );
    expect(l.redact("We rest at the Inn")).toBe(`We rest at the ${HIDDEN}`);
  });
  it("hides a known entity's name that is also a hidden name", () => {
    const l = lensOf(
      world(
        '---\nbardo: place\nid: kai\nname: "Kai"\n---\n',
        npc("hooded-figure", "Kai", "a hooded figure"),
      ),
    );
    expect(l.redact("Kai nods")).toBe(`${HIDDEN} nods`);
  });
});
