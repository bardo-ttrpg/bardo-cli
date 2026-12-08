// Issue #68, item 1: a hidden name or a secret value written in a variant a reader cannot tell
// from it (case, accents either way, full width, look-alike letters, invisible characters) is
// hidden by player views and refused by the recap check alike: both read it through one skeleton.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { recapChecker } from "../src/commands/recap.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { resolveNames } from "../src/sight/sight.ts";
import { seenForm, skeleton, skeletonOf } from "../src/skeleton.ts";
import {
  HIDDEN,
  hasWord,
  makeLens,
  nameClashes,
  nameInShownAs,
  PROTOCOL_WORDS,
  secretFit,
} from "../src/views/lens.ts";
import type { Entity } from "../src/world.ts";

const c = (...codes: number[]) => String.fromCodePoint(...codes);
const ZWSP = c(0x200b);

const entity = (text: string): Entity => {
  const { header, body } = parseEntityFile(text);
  if (!header) throw new Error("no header");
  return { path: `${header.kind}s/${header.id}.md`, header, body };
};
const npc = (id: string, name: string, more = "") =>
  `---\nbardo: npc\nid: ${id}\nname: "${name}"\n${more}at: road\n---\n`;
const ODA = '---\nbardo: character\nid: oda\nname: "Oda"\nat: road\n---\n';
const ROAD = '---\nbardo: place\nid: road\nname: "Road"\n---\n';
const party = (...texts: string[]) =>
  makeLens(
    { kind: "party" },
    {
      config: { ...defaultConfig("T"), party: ["oda"] },
      entities: new Map(
        [ODA, ROAD, ...texts].map((t) => {
          const e = entity(t);
          return [e.header.id, e] as const;
        }),
      ),
      claims: [],
    },
  );
type Lens = ReturnType<typeof party>;
/** Whether the recap check refuses `text` for what the lens hides. */
const refused = (lens: Lens, text: string) =>
  recapChecker({ terms: [], prose: [], party: [] }, lens)(text)?.hidden ===
  true;
/** What a view reads of text it saw then: tokenized as the sight keeps it, read back now. */
const readBack = (lens: Lens, text: string) =>
  lens.redact(resolveNames(lens.tokenize(text), lens));

const PILGRIM = "a hooded pilgrim";
const ide = party(npc("pilgrim", "Ide", `shown_as: "${PILGRIM}"\n`));

describe("the issue's cases: views hide them and the recap check refuses them", () => {
  const cases: [string, Lens, string, string][] = [
    ["Íde", ide, "We met Íde.", `We met ${PILGRIM}.`],
    ["Idé", ide, "We met Idé.", `We met ${PILGRIM}.`],
    ["full-width ＩＤＥ", ide, "We met ＩＤＥ.", `We met ${PILGRIM}.`],
    ["Cyrillic І", ide, `We met ${c(0x406)}de.`, `We met ${PILGRIM}.`],
    ["a zero-width space", ide, `We met I${ZWSP}de.`, `We met ${PILGRIM}.`],
    [
      "Zoe for Zoë",
      party(npc("girl", "Zoë", 'shown_as: "a red-haired girl"\n')),
      "Zoe came.",
      "a red-haired girl came.",
    ],
    [
      "Zoe Bronte for Zoë Brontë",
      party(npc("girl", "Zoë Brontë", 'shown_as: "a red-haired girl"\n')),
      "Zoe Bronte came.",
      "a red-haired girl came.",
    ],
    [
      "Angstrom for the secret Ångström",
      party(npc("hob", "Hob", 'secret:\n  code: "Ångström"\n')),
      "Code was Angstrom.",
      `Code was ${HIDDEN}.`,
    ],
    [
      "José for Jose",
      party(npc("fisher", "Jose", 'shown_as: "a quiet fisher"\n')),
      "José came.",
      "a quiet fisher came.",
    ],
  ];
  for (const [what, lens, text, shown] of cases)
    it(what, () => {
      expect(lens.redact(text)).toBe(shown);
      expect(readBack(lens, text)).toBe(shown);
      expect(refused(lens, text)).toBe(true);
    });
  it("a Cyrillic look-alike in a secret value is hidden too", () => {
    const lens = party(npc("hob", "Hob", 'secret:\n  code: "black-sigil"\n'));
    const text = `The ${c(0x441)}ode is bla${c(0x441)}k-sigil.`;
    expect(lens.redact(text)).toBe(`The ${c(0x441)}ode is ${HIDDEN}.`);
    expect(refused(lens, text)).toBe(true);
  });
  it("a whole name a control character splits is read whole", () => {
    const lens = party(
      npc("pilgrim", "Sister Ide", `shown_as: "${PILGRIM}"\n`),
    );
    expect(lens.redact(`Sis${c(0x1b)}ter Ide came.`)).toBe(`${PILGRIM} came.`);
  });
});

describe("what folding must not hide", () => {
  const vell = party(
    npc("guard", "Mara Vell", 'shown_as: "a one-eyed guard"\n'),
  );
  it("a word of a hidden name in lower case stays an ordinary word, accented or not", () => {
    for (const text of [
      "a vell of mist",
      "a véll of mist",
      "a ＶＥＬＬ of mist",
    ])
      expect(vell.redact(text), text).toBe(
        text.startsWith("a ＶＥＬＬ") ? `a ${HIDDEN} of mist` : text,
      );
    expect(vell.redact("Véll grins.")).toBe(`${HIDDEN} grins.`);
  });
  it("only whole words: a word that shares letters with the name is left alone", () => {
    for (const text of [
      "Ida came.",
      "An idea came.",
      "Ideas came.",
      "Inside, they rested.",
      "Iden came.",
    ])
      expect(ide.redact(text), text).toBe(text);
  });
  it("marks that spell in another script are kept: a kana or Devanagari word is not its bare letters", () => {
    const kaki = party(npc("kaki", "かき", `shown_as: "${PILGRIM}"\n`));
    expect(kaki.redact("がき")).toBe("がき");
    expect(kaki.redact("かき")).toBe(PILGRIM);
    const ram = party(npc("ram", "राम", `shown_as: "${PILGRIM}"\n`));
    expect(ram.redact("रम")).toBe("रम");
    expect(ram.redact("राम")).toBe(PILGRIM);
  });
  it("a Greek or Cyrillic name stays blind to case", () => {
    const nikos = party(npc("nikos", "Νίκος", `shown_as: "${PILGRIM}"\n`));
    expect(nikos.redact("ΝΙΚΟΣ came.")).toBe(`${PILGRIM} came.`);
    const ivan = party(npc("ivan", "Иван", `shown_as: "${PILGRIM}"\n`));
    expect(ivan.redact("ИВАН came.")).toBe(`${PILGRIM} came.`);
  });
  it("an ordinary word a hidden name folds to is a HIDDEN_NAME_COMMON, as the plain word is", () => {
    const h = entity(
      npc("girl", "Ané", 'shown_as: "a red-haired girl"\n'),
    ).header;
    expect(nameClashes([h], ["the ane was dry"])(h)).toBe("HIDDEN_NAME_COMMON");
    expect(nameClashes([h], ["the anger was dry"])(h)).toBeNull();
  });
  it("a secret value that folds to a word of Bardo's output, or to one letter, is not searched for", () => {
    expect(secretFit("Nöne")).toBe("unsearchable");
    expect(secretFit(`a${c(0x300, 0x316)}`)).toBe("short");
    expect(secretFit("Ångström")).toBe("searchable");
  });
});

describe("the checks that compare names agree with the views", () => {
  it("a shown-as that holds a variant of the name is refused", () => {
    expect(
      nameInShownAs({ name: "Zoë Brontë", shownAs: "a girl called Zoe" }),
    ).toBe(true);
    expect(hasWord("Code was Angstrom.", "Ångström")).toBe(true);
  });
});

// A variant of a word a reader cannot tell from it: each letter in another case, accented, full
// width or a look-alike from another script, with invisible characters between letters.
const LOOKS: Readonly<Record<string, readonly number[]>> = {
  a: [0x430, 0x3b1],
  c: [0x441],
  e: [0x435],
  i: [0x456, 0x3b9],
  o: [0x43e, 0x3bf],
  p: [0x440, 0x3c1],
  x: [0x445],
  y: [0x443],
  k: [0x3ba],
};
const ACCENTS = [0x300, 0x301, 0x302, 0x303, 0x308, 0x30a];
const INVISIBLE = [0x200b, 0x200c, 0x200d, 0x2060, 0xad, 0xfe0f];
const letterVariant = (ch: string) =>
  fc.oneof(
    fc.constant(ch),
    fc.constant(ch.toUpperCase()),
    fc.constantFrom(...ACCENTS).map((m) => `${ch}${c(m)}`.normalize("NFC")),
    // full width
    fc.constant(c((ch.codePointAt(0) ?? 0) + 0xfee0)),
    ...(LOOKS[ch]
      ? [fc.constantFrom(...(LOOKS[ch] ?? [])).map((n) => c(n))]
      : []),
  );
const variantOf = (word: string) =>
  fc
    .tuple(
      ...Array.from(word, (ch) =>
        fc.tuple(
          letterVariant(ch),
          fc.option(
            fc.constantFrom(...INVISIBLE).map((n) => c(n)),
            {
              nil: "",
            },
          ),
        ),
      ),
    )
    .map((parts) =>
      parts.map(([l, z], i) => (i === parts.length - 1 ? l : l + z)).join(""),
    );
const word = fc
  .stringMatching(/^[a-z]{3,8}$/)
  .filter((w) => !PROTOCOL_WORDS.has(w));
const SAID = new Set([
  "we",
  "met",
  "today",
  "hooded",
  "pilgrim",
  "code",
  "was",
]);

/** A word and a variant of it. */
const varied = word
  .filter((w) => !SAID.has(w))
  .chain((w) => fc.tuple(fc.constant(w), variantOf(w)));

describe("views and the recap check agree on every variant (property)", () => {
  it("of a hidden name", () => {
    fc.assert(
      fc.property(varied, ([name, v]) => {
        const n = name.charAt(0).toUpperCase() + name.slice(1);
        const lens = party(npc("pilgrim", n, `shown_as: "${PILGRIM}"\n`));
        const text = `We met ${v} today.`;
        expect(skeleton(v)).toBe(name);
        // a lower-case variant of a name written with a capital reads [hidden] (issue #66)
        expect([
          `We met ${PILGRIM} today.`,
          `We met ${HIDDEN} today.`,
        ]).toContain(lens.redact(text));
        expect(refused(lens, text)).toBe(true);
      }),
    );
  });
  it("of a secret value", () => {
    fc.assert(
      fc.property(varied, ([value, v]) => {
        const lens = party(npc("hob", "Hob", `secret:\n  code: "${value}"\n`));
        const text = `The code was ${v}.`;
        expect(lens.redact(text)).toBe(`The code was ${HIDDEN}.`);
        expect(refused(lens, text)).toBe(true);
      }),
    );
  });
});

describe("the skeleton (property)", () => {
  const text = fc.string({ unit: "binary", maxLength: 40 });
  it("is printable ASCII in lower case, and reads its own skeleton as itself", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (t) => {
        expect(skeleton(t)).toBe(t.toLowerCase());
      }),
    );
    fc.assert(
      fc.property(text, (t) => {
        expect(skeleton(skeleton(t))).toBe(skeleton(t));
        expect(skeleton(seenForm(t))).toBe(skeleton(t));
      }),
    );
  });
  it("says where in the text each code unit comes from", () => {
    fc.assert(
      fc.property(text, (t) => {
        const s = skeletonOf(t);
        expect(s.text).toBe(skeleton(t));
        if (s.from === null || s.to === null) return;
        for (let i = 0; i < s.text.length; i++) {
          const a = s.from[i] ?? -1;
          const b = s.to[i] ?? -1;
          expect(0 <= a && a < b && b <= t.length).toBe(true);
          if (i > 0) expect(a).toBeGreaterThanOrEqual(s.from[i - 1] ?? 0);
          // a mark kept on the letter before it reads otherwise alone
          const u = String.fromCodePoint(s.text.codePointAt(i) ?? 0);
          if (!/^\p{M}|^[\udc00-\udfff]/u.test(u))
            expect(skeleton(t.slice(a, b))).toContain(u);
        }
      }),
    );
  });
});
