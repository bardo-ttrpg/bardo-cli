// A hidden name that a compatibility character (`℅`, which reads as `c/o`) stands for, beside a
// hidden name that begins inside what that character reads as: the replacement covers the whole
// character, whichever of the names matched part of it (docs/perception.md, "variants").
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { isValidId } from "../src/campaign/path.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { foldOf } from "../src/skeleton.ts";
import { HIDDEN, makeLens } from "../src/views/lens.ts";

const lensOf = (...hidden: readonly (readonly [id: string, name: string])[]) =>
  makeLens(
    { kind: "party" },
    {
      config: { ...defaultConfig("T"), party: ["wren"] },
      entities: new Map(
        hidden.map(([id, name]) => {
          const { header, body } = parseEntityFile(
            `---\nbardo: npc\nid: ${id}\nname: "${name}"\nshown_as: "${SHOWN_AS}"\n---\n`,
          );
          if (!header) throw new Error("no header");
          return [id, { path: `npcs/${id}.md`, header, body }] as const;
        }),
      ),
      claims: [],
    },
  );

const SHOWN_AS = "a stranger";

// every character the fold expands to several, with a "/" among them
const LIGATURES = [
  ["℀", "A/c"],
  ["℁", "A/s"],
  ["℅", "C/o"],
  ["℆", "C/u"],
] as const;

/** What is left of an output once each [hidden] is taken out, as letters and digits. */
const shown = (out: string) =>
  foldOf(out.split(HIDDEN).join(" ").split(SHOWN_AS).join(" ")).text.replace(
    /[^a-z0-9]/g,
    "",
  );

describe("redaction covers whole compatibility characters", () => {
  it("covers ℅ when a hidden name begins inside what it reads as", () => {
    const lens = lensOf(["co", "C/o"], ["oak", "Oak"]);
    expect(lens.redact("℅ak")).toBe(`${HIDDEN}${HIDDEN}`);
    expect(lens.redact("C/oak")).toBe(`C/${HIDDEN}`);
  });
  it("covers ℀ when a hidden name begins inside what it reads as", () => {
    const lens = lensOf(["ac", "A/c"], ["cot", "Cot"]);
    expect(lens.redact("℀ot")).toBe(`${HIDDEN}${HIDDEN}`);
    expect(lens.redact("A/cot")).toBe(`A/${HIDDEN}`);
  });
  it.each(LIGATURES.map(([c, n]) => [c, n] as const))(
    "covers %s, read as %s, whole",
    (c, name) => {
      const tail = name.slice(-1).toLowerCase();
      const lens = lensOf(["lig", name], ["tail", `${tail}k`]);
      expect(lens.redact(`${c}k`)).not.toContain(c);
      expect(shown(lens.redact(`${c}k`))).toBe("");
    },
  );
  describe.each(LIGATURES)(
    "%s at a word's start, middle and end, and by a space",
    (c, name) => {
      const tail = name.slice(-1).toLowerCase();
      const lens = lensOf(["lig", name], ["tail", `${tail}k`]);
      it.each([
        ["start", `${c}k`],
        ["start, spaced", `we ${c}k at`],
        ["middle", `x${c}k`],
        ["end", `k${c}`],
        ["alone", c],
        ["beside spaces", ` ${c} `],
        ["twice", `${c}k ${c}`],
      ])("%s", (_where, text) => {
        const out = lens.redact(text);
        expect(out).not.toContain(c);
        expect(shown(out)).not.toMatch(new RegExp(`${tail}k`));
      });
    },
  );
  it("leaves no letter of the names in sequence, whichever way the text spells them", () => {
    const letters = fc.stringMatching(/^[a-z]{1,4}$/);
    fc.assert(
      fc.property(
        fc.constantFrom(...LIGATURES),
        letters,
        fc.stringMatching(/^[a-z]{3,6}$/).filter(isValidId),
        fc.boolean(),
        fc.constantFrom("", " ", "-"),
        (lig, suffix, id, plain, gap) => {
          const [c, name] = lig;
          const second = `${name.slice(-1).toLowerCase()}${suffix}`;
          fc.pre(id !== "lig");
          const lens = lensOf(["lig", name], [id, second]);
          const out = lens.redact(`${gap}${plain ? name : c}${suffix}${gap}`);
          expect(out).not.toContain(c);
          expect(shown(out)).not.toContain(second);
          if (!plain) expect(shown(out)).not.toContain(suffix);
        },
      ),
    );
  });
});
