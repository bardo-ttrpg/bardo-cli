import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  isValidId,
  LATIN_SPELLINGS,
  slugify,
  slugifyUnspelled,
} from "../src/campaign/path.ts";
import { idRevealsName } from "../src/views/lens.ts";
import { campaignIdOf } from "../src/world/deepWorld.ts";

it("ends no id with a dash, before or after the cut to 64", () => {
  expect(slugify("a!")).toBe("a");
  expect(slugify(`${"a".repeat(63)} b`)).toBe("a".repeat(63));
});

describe("slugify spells the Latin letters that do not decompose (#207)", () => {
  it("gives the usual ASCII spelling, in both cases", () => {
    for (const [letter, spelling] of Object.entries(LATIN_SPELLINGS)) {
      expect(slugify(`b${letter}x`)).toBe(`b${spelling}x`);
      expect(slugify(`B${letter.toUpperCase()}X`)).toBe(`b${spelling}x`);
    }
  });
  it("makes the ids the issue expects", () => {
    expect(slugify("Søren")).toBe("soren");
    expect(slugify("Łukasz")).toBe("lukasz");
    expect(slugify("Æsir")).toBe("aesir");
    expect(slugify("Þór")).toBe("thor");
    expect(slugify("Straße")).toBe("strasse");
    expect(slugify("José")).toBe("jose");
    expect(slugify("Sister Ide")).toBe("sister-ide");
  });
  it("keeps every id valid", () => {
    for (const name of ["ß".repeat(80), "Æ".repeat(70), "Þ-Þ"])
      expect(isValidId(slugify(name) ?? "")).toBe(true);
  });
  it("slugifyUnspelled is what slugify gave before", () => {
    expect(slugifyUnspelled("Søren")).toBe("s-ren");
    expect(slugifyUnspelled("Þór")).toBe("or");
    expect(slugifyUnspelled("José")).toBe("jose");
  });
});

describe("a seeded world keeps the ids it was generated with (#207)", () => {
  it("campaignIdOf reads the name as slugify did before", () => {
    expect(
      campaignIdOf("Søren's Rest", "p_0123456789abcdef", new Set(), "town"),
    ).toBe("s-ren-s-rest-012345");
  });
});

describe("a hidden name with these letters is still caught in an id (#207)", () => {
  const hidden = (id: string, name: string) =>
    idRevealsName({ id, name, shownAs: "a hooded pilgrim" });
  it("catches the transliterated id and the id made before the table", () => {
    for (const id of ["soren", "s-ren", "soren-2"])
      expect(hidden(id, "Søren")).toBe(true);
    for (const id of ["thor", "or"]) expect(hidden(id, "Þór")).toBe(true);
    expect(hidden("strasse", "Straße")).toBe(true);
    expect(hidden("stra-e", "Straße")).toBe(true);
  });
  it("catches an alias and a word of a longer name", () => {
    expect(
      idRevealsName({
        id: "lukasz",
        name: "Oda",
        aliases: ["Łukasz"],
        shownAs: "a stranger",
      }),
    ).toBe(true);
    expect(hidden("aesir", "Sister Æsir")).toBe(true);
  });
  it("is still false for an id that holds none of the name", () => {
    expect(hidden("hooded-pilgrim", "Søren")).toBe(false);
  });
});

const STOP = new Set(["a", "an", "the", "of", "and"]);
const oldWords = (s: string) =>
  (slugifyUnspelled(s) ?? "")
    .split("-")
    .filter((w) => w !== "" && !STOP.has(w));
const oldReveals = (h: Parameters<typeof idRevealsName>[0]) => {
  if (h.shownAs === undefined) return false;
  const shown = new Set(oldWords(h.shownAs));
  const hidden = new Set(
    [h.name, ...(h.aliases ?? [])]
      .flatMap(oldWords)
      .filter((w) => !shown.has(w)),
  );
  return h.id.split(/[-_]/).some((part) => hidden.has(part));
};

describe("idRevealsName is never weaker than it was (#207)", () => {
  it("still reveals when shown_as holds only the spelled word", () => {
    expect(
      idRevealsName({ id: "soren", name: "Soren Ulv", shownAs: "Søren" }),
    ).toBe(true);
    expect(
      idRevealsName({ id: "soren", name: "Soren", shownAs: "Søren" }),
    ).toBe(true);
  });
  it("is true whenever the old logic was true, and that happens often", () => {
    const WORDS = [
      "Søren",
      "Soren",
      "Þór",
      "Thor",
      "Straße",
      "Strasse",
      "Łukasz",
      "Lukasz",
      "Æsir",
      "Aesir",
      "Ødegaard",
      "Odegaard",
      "Đorđe",
      "Dorde",
      "Œuvre",
      "Oeuvre",
      "ẞ",
      "Ħal",
      "Hal",
      "Ðor",
      "Mara",
      "Vell",
      "the",
      "a",
    ];
    const cased = fc.oneof(
      fc.constantFrom(...WORDS),
      fc.constantFrom(...WORDS).map((w) => w.toUpperCase()),
      fc.constantFrom(...WORDS).map((w) => w.toLowerCase()),
    );
    const phrase = fc
      .array(cased, { minLength: 1, maxLength: 3 })
      .map((w) => w.join(" "));
    const unrelated = fc.constantFrom("hooded-pilgrim", "x", "wren", "mara");
    let total = 0;
    let old = 0;
    fc.assert(
      fc.property(
        phrase,
        fc.option(phrase, { nil: undefined }),
        fc.array(phrase, { maxLength: 1 }),
        fc.nat(5),
        fc.nat(5),
        unrelated,
        (name, shownAs, aliases, pick, from, other) => {
          const slugs = [name, ...aliases].flatMap((n) =>
            [slugify(n), slugifyUnspelled(n)].flatMap((x) =>
              (x ?? "").split("-"),
            ),
          );
          const id =
            pick === 5 ? other : (slugs[(pick + from) % slugs.length] ?? other);
          const h = {
            id,
            name,
            aliases,
            ...(shownAs === undefined ? {} : { shownAs }),
          };
          total++;
          if (oldReveals(h)) {
            old++;
            expect(idRevealsName(h)).toBe(true);
          }
        },
      ),
      { numRuns: 3000 },
    );
    expect(old / total).toBeGreaterThan(0.1);
  });
});
