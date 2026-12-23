// A hidden name written with a Latin letter that NFD does not take apart (ø, ł, æ, þ, đ, ß, œ, ı,
// ħ) is hidden in its plain ASCII spelling too ("Bjorn" for "Bjørn", "Lodz" for "Łódź"), and the
// other way round: the one fold table (skeleton.ts LATIN_ASCII) reads both the name and the text.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import * as skeleton from "../src/skeleton.ts";
import { foldOf, readAs } from "../src/skeleton.ts";
import { makeLens } from "../src/views/lens.ts";

const SHOWN_AS = "a stranger";

const lensOf = (name: string) => {
  const { header, body } = parseEntityFile(
    `---\nbardo: npc\nid: who\nname: "${name}"\nshown_as: "${SHOWN_AS}"\n---\n`,
  );
  if (!header) throw new Error("no header");
  return makeLens(
    { kind: "party" },
    {
      config: { ...defaultConfig("T"), party: ["wren"] },
      entities: new Map([
        ["who", { path: "npcs/who.md", header, body }] as const,
      ]),
      claims: [],
    },
  );
};

// the reading each letter should get, written out here, not read from the table under test
const PAIRS = Object.entries({
  "\u00e6": "ae",
  "\u00f8": "o",
  "\u00fe": "th",
  "\u00f0": "d",
  "\u0111": "d",
  "\u0127": "h",
  "\u0142": "l",
  "\u0153": "oe",
  "\u00df": "ss",
  "\u0131": "i",
  "\u014b": "n",
  "\u0167": "t",
  "\u0138": "q",
});
const LATIN_ASCII: Readonly<Record<string, string>> = Object.fromEntries(PAIRS);
const ascii = (s: string) =>
  [...s].map((c) => LATIN_ASCII[c.toLowerCase()] ?? c).join("");

describe("the Latin-ASCII fold table", () => {
  it("holds only letters NFD leaves whole, each read as plain ASCII letters", () => {
    expect(skeleton.LATIN_ASCII).toEqual(LATIN_ASCII);
    for (const [ch, plain] of PAIRS) {
      expect(ch.normalize("NFD"), ch).toBe(ch);
      expect(plain, ch).toMatch(/^[a-z]+$/);
    }
  });

  it("reads the recap text as the plain spelling too", () => {
    for (const [ch, plain] of PAIRS)
      expect(readAs(`x${ch}y`).toLowerCase(), ch).toBe(`x${plain}y`);
  });

  it.each([
    ["Bjørn", "Bjorn"],
    ["Łódź", "Lodz"],
    ["Æsir", "Aesir"],
    ["Þor", "Thor"],
    ["Đorđe", "Dorde"],
    ["Hħarn", "Hharn"],
    ["Cœur", "Coeur"],
    ["Straße", "Strasse"],
    ["Ismaıl", "Ismail"],
  ])("hides %s written as %s, and the reverse", (real, plain) => {
    expect(lensOf(real).redact(`We saw ${plain} there`)).toBe(
      `We saw ${SHOWN_AS} there`,
    );
    expect(lensOf(plain).redact(`We saw ${real} there`)).toBe(
      `We saw ${SHOWN_AS} there`,
    );
    expect(foldOf(real).text).toBe(foldOf(plain).text);
  });

  it("reads a name and its ASCII spelling alike, in any case and any mix of the letters", () => {
    const letter = fc.constantFrom(
      ...PAIRS.flatMap(([c]) => [c, c.toUpperCase()]),
      ..."bkmvrt",
    );
    fc.assert(
      fc.property(
        fc.array(letter, { minLength: 3, maxLength: 8 }),
        (letters) => {
          const name = `Q${letters.join("")}`;
          expect(foldOf(name).text).toBe(foldOf(ascii(name)).text);
          const lens = lensOf(name);
          for (const said of [name, ascii(name), ascii(name).toUpperCase()])
            expect(lens.redact(`we met ${said}.`), said).toBe(
              `we met ${SHOWN_AS}.`,
            );
        },
      ),
      { numRuns: 150 },
    );
  });
});
