// Issue #68, item 1: a hidden name or a secret value written in a variant a reader cannot tell
// from it (case, accents either way, full width, look-alike letters, invisible characters) is
// hidden by player views (they search for its fold, skeleton.ts) and refused by the recap check.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { recapChecker } from "../src/commands/recap.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { type Claim, nameStamp } from "../src/knowledge/knowledge.ts";
import { resolveNames } from "../src/sight/sight.ts";
import { fold, foldOf, SEAM, seenForm } from "../src/skeleton.ts";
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
const knowing = (claims: readonly Claim[], ...texts: string[]) =>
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
      claims,
    },
  );
const party = (...texts: string[]) => knowing([], ...texts);
/** Oda has learned the name `name` of `id`. */
const told = (id: string, name: string): Claim => ({
  id: `k_${id}`,
  holder: "oda",
  about: { kind: "name", id },
  mode: "told",
  aware: true,
  state: "active",
  source: { kind: "event", ref: "ev-1" },
  sourceRevision: 1,
  at: 1,
  secret: false,
  named: nameStamp(name),
});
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
      "a mark that composes with nothing",
      ide,
      `We met I${c(0x336)}de.`,
      `We met ${PILGRIM}.`,
    ],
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
  it("a secret value is judged as written: one that folds to a word of Bardo's output is still searched for", () => {
    expect(secretFit("None")).toBe("unsearchable");
    expect(secretFit("Nöne")).toBe("searchable");
    expect(secretFit("Ångström")).toBe("searchable");
  });
});

describe("the checks that compare names agree with the views", () => {
  it("a shown-as that holds a variant of the name is refused", () => {
    expect(
      nameInShownAs({ name: "Zoë Brontë", shownAs: "a girl called Zoe" }),
    ).toBe(true);
    expect(hasWord("Code was Angstrom.", "Ångström")).toBe(true);
    expect(nameInShownAs({ name: "Rose", shownAs: "a rosé seller" })).toBe(
      true,
    );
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
        expect(fold(v)).toBe(name);
        // a lower-case variant of a name written with a capital reads [hidden] (issue #66)
        // a mark left beside the hidden name is no leak, as for a secret value below; it may
        // compose with the shown name's last letter (m + U+0301 is one letter), so decompose first
        expect([
          `We met ${PILGRIM} today.`,
          `We met ${HIDDEN} today.`,
        ]).toContain(lens.redact(text).normalize("NFD").replace(/\p{M}/gu, ""));
        expect(refused(lens, text)).toBe(true);
      }),
      // CI found it: a mark on the variant's last letter stays beside the shown name
      { examples: [[["ahf", "AHf\u0300"]], [["hnb", "HNb\u0301"]]] },
    );
  });
  it("of a secret value", () => {
    fc.assert(
      fc.property(varied, ([value, v]) => {
        const lens = party(npc("hob", "Hob", `secret:\n  code: "${value}"\n`));
        const text = `The code was ${v}.`;
        // a mark left beside the hidden value is no leak: only a space or the end takes it along
        expect(lens.redact(text).replace(/\p{M}/gu, "")).toBe(
          `The code was ${HIDDEN}.`,
        );
        expect(refused(lens, text)).toBe(true);
      }),
    );
  });
});

describe("the fold (property)", () => {
  // whole graphemes of any script, and any code points at all
  const texts = [
    fc.string({ unit: "grapheme", maxLength: 30 }),
    fc.string({ unit: "binary", maxLength: 30 }),
  ];
  it("reads printable ASCII as itself in lower case", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (t) => {
        expect(fold(t)).toBe(t.toLowerCase());
      }),
    );
  });
  it("reads its own fold, and the seen form, as the text", () => {
    for (const text of texts)
      fc.assert(
        fc.property(text, (t) => {
          expect(fold(fold(t))).toBe(fold(t));
          expect(fold(seenForm(t))).toBe(fold(t));
        }),
      );
  });
  it("is blind to case as a case-blind regular expression is", () => {
    for (const text of texts)
      fc.assert(
        fc.property(text, (t) => {
          expect(fold(t.toUpperCase())).toBe(fold(t.toLowerCase()));
        }),
      );
  });
  it("says where in the text each code unit comes from", () => {
    for (const text of texts)
      fc.assert(
        fc.property(text, (raw) => {
          const t = raw.normalize("NFC");
          const s = foldOf(t);
          expect(s.text.split(SEAM).join("")).toBe(fold(t));
          if (s.from === null || s.to === null) return;
          for (let i = 0; i < s.text.length; i++) {
            const a = s.from[i] ?? -1;
            const b = s.to[i] ?? -1;
            expect(0 <= a && a < b && b <= t.length).toBe(true);
            if (i > 0) expect(a).toBeGreaterThanOrEqual(s.from[i - 1] ?? 0);
            // a mark kept on the letter before it reads otherwise alone
            const u = String.fromCodePoint(s.text.codePointAt(i) ?? 0);
            if (u !== SEAM && !/^\p{M}|^[\udc00-\udfff]/u.test(u))
              expect(fold(t.slice(a, b))).toContain(u);
          }
        }),
      );
  });
});

// The review of the first fix (issue #68): each case main hid, refused or warned about, and the
// first fix let through, with what the matching before #68 gave.
describe("what a character next to a name does: the name is still a whole word", () => {
  const SMITH = "a tall smith";
  const rook = party(
    npc("rook", "Rook", `shown_as: "${SMITH}"\n`),
    npc("hob", "Hob", 'secret:\n  code: "Acme"\n'),
  );
  it("the review's repro: a zero-width space and a trademark sign", () => {
    const text = `Rook${ZWSP}was here. Rook™ tools. Acme™ crates.`;
    const shown = `${SMITH}${ZWSP}was here. ${SMITH}™ tools. ${HIDDEN}™ crates.`;
    expect(rook.redact(text)).toBe(shown);
    expect(readBack(rook, text)).toBe(shown);
    expect(refused(rook, text)).toBe(true);
  });
  const after: [string, string][] = [
    ["word joiner", c(0x2060)],
    ["soft hyphen", c(0xad)],
    ["variation selector 16", c(0xfe0f)],
    ["tag character", c(0xe0041)],
    ["combining grapheme joiner", c(0x34f)],
    ["Arabic letter mark", c(0x61c)],
    ["line separator", c(0x2028)],
    ["vertical tab", c(0x0b)],
    ["next line", c(0x85)],
    ["a lone carriage return", "\r"],
    ["service mark", "℠"],
    ["numero sign", "№"],
    ["kilogram sign", "㎏"],
    ["account of", "℀"],
  ];
  for (const [what, ch] of after)
    it(`a ${what} right after a name`, () => {
      const text = `Rook${ch}was here. Acme${ch}crates.`;
      // a mark after a name stays where it is, as on main: a letter beside what replaces the name
      // would take the word after it
      expect(rook.redact(text)).toBe(
        `${SMITH}${ch}was here. ${HIDDEN}${ch}crates.`,
      );
      expect(refused(rook, text)).toBe(true);
    });
  it("Thai, its words set apart by zero-width spaces", () => {
    const somchai = party(npc("somchai", "สมชาย", `shown_as: "${PILGRIM}"\n`));
    const text = `เราเจอ${ZWSP}สมชาย${ZWSP}วันนี้`;
    expect(somchai.redact(text)).toBe(`เราเจอ${ZWSP}${PILGRIM}${ZWSP}วันนี้`);
    expect(refused(somchai, text)).toBe(true);
  });
  it("a match that starts inside an expanded character takes the whole character", () => {
    const cab = party(npc("hob", "Hob", 'secret:\n  code: "cab"\n'));
    expect(cab.redact("x ℀ab y")).toBe(`x ${HIDDEN} y`);
  });
});

describe("a name or value whose fold is one of Bardo's words or one letter", () => {
  it("is hidden in its written form and variants of it, never as the bare word", () => {
    const tran = party(npc("tran", "Trần Ân", `shown_as: "${PILGRIM}"\n`));
    expect(tran.redact("Ân came.")).toBe(`${HIDDEN} came.`);
    expect(refused(tran, "Ân came.")).toBe(true);
    expect(tran.redact("An owl came.")).toBe("An owl came.");
    const to = party(npc("ferryman", "Tô", `shown_as: "${PILGRIM}"\n`));
    expect(to.redact("Tô came to town.")).toBe(`${PILGRIM} came to town.`);
    expect(to.redact("TÔ came.")).toBe(`${PILGRIM} came.`);
    expect(to.redact("To town.")).toBe("To town.");
  });
  for (const value of ["Códe", "Dáta", "Hídden", "Nó", "Tô", "Ás"])
    it(`the secret ${value}`, () => {
      const lens = party(npc("hob", "Hob", `secret:\n  code: "${value}"\n`));
      const bare = fold(value);
      expect(lens.redact(`It was ${value}.`)).toBe(`It was ${HIDDEN}.`);
      expect(refused(lens, `It was ${value}.`)).toBe(true);
      expect(lens.redact(`It was ${value.toUpperCase()}.`)).toBe(
        `It was ${HIDDEN}.`,
      );
      expect(lens.redact(`It was ${bare}.`)).toBe(`It was ${bare}.`);
    });
});

describe("look-alikes the recap check reads both ways, and pointed text", () => {
  const cases: [string, string][] = [
    ["Eve", `E${c(0x3bd)}e`],
    ["Luke", `L${c(0x3c5)}ke`],
    ["خالد", "خَالِد"],
    ["דוד", "דָּוִד"],
    ["Вера", `${c(0x1c80)}ера`],
  ];
  for (const [name, written] of cases)
    it(`${written} for ${name}`, () => {
      const lens = party(npc("x", name, `shown_as: "${PILGRIM}"\n`));
      expect(refused(lens, `We met ${written}.`)).toBe(true);
    });
  it("views hide the old Cyrillic form, the pointed spellings and ν for v", () => {
    // the old form of в is a small letter: a lower-case use of a name (issue #66)
    for (const [i, shown] of [
      [0, PILGRIM],
      [2, PILGRIM],
      [3, PILGRIM],
      [4, HIDDEN],
    ] as const) {
      const [name, written] = cases[i] ?? ["", ""];
      const lens = party(npc("x", name, `shown_as: "${PILGRIM}"\n`));
      expect(lens.redact(`We met ${written}.`), name).toBe(`We met ${shown}.`);
    }
  });
});

describe("a name the view knows still shows where main showed it, beside a hidden name it folds onto", () => {
  it("known Idé beside a hidden Ide", () => {
    const lens = party(
      npc("pilgrim", "Ide", `shown_as: "${PILGRIM}"\n`),
      npc("baker", "Idé"),
    );
    expect(lens.redact("Idé baked.")).toBe("Idé baked.");
    expect(lens.redact("Ide came.")).not.toContain("Ide");
  });
  it("known Rosé Marin beside a hidden Rose", () => {
    const lens = party(
      npc("rose", "Rose", `shown_as: "${PILGRIM}"\n`),
      npc("marin", "Rosé Marin"),
    );
    expect(lens.redact("Rosé Marin baked.")).toBe("Rosé Marin baked.");
    expect(lens.redact("Rosé baked.")).toBe("Rosé baked.");
    expect(lens.redact("Rose came.")).not.toContain("Rose");
  });
});

describe("over-masking, as the written rule has it", () => {
  // a lower-case use of a name written with a capital reads [hidden] (issue #66); an accented
  // ordinary word is that word in a reader's eyes, and HIDDEN_NAME_COMMON warns of it
  it("rosé with a hidden Rose, and και with a hidden Kai, read [hidden]", () => {
    const rose = party(npc("rose", "Rose", `shown_as: "${PILGRIM}"\n`));
    expect(rose.redact("a glass of rosé")).toBe(`a glass of ${HIDDEN}`);
    const kai = party(npc("kai", "Kai", `shown_as: "${PILGRIM}"\n`));
    expect(kai.redact("ο Νίκος και η Ελένη")).toBe(`ο Νίκος ${HIDDEN} η Ελένη`);
  });
  it("check warns where a hidden name folds onto a common word", () => {
    const h = entity(npc("rose", "Rose", `shown_as: "${PILGRIM}"\n`)).header;
    expect(nameClashes([h], ["a glass of rosé"])(h)).toBe("HIDDEN_NAME_COMMON");
  });
});

// The second review of the fix (issue #68), as the third narrowed it: player views and sights
// need a word's edges in a script that writes no spaces, as on main; the recap check alone also
// counts a name next to a letter of such a script.
describe("a name next to the letters of a script that writes no spaces", () => {
  const cases: [string, string][] = [
    ["김민준", "오늘 김민준을 만났다."],
    ["지수", "지수가 웃었다."],
    ["Ide", "Ide를 만났다"],
    ["สมชาย", "เราเจอสมชายวันนี้"],
    ["王明", "我们见到王明了。"],
  ];
  for (const [name, text] of cases)
    it(`${text} for ${name}: the recap check refuses it, the views show it as main did`, () => {
      const lens = party(npc("x", name, `shown_as: "${PILGRIM}"\n`));
      expect(refused(lens, text)).toBe(true);
      expect(lens.redact(text)).toBe(text);
      expect(readBack(lens, text)).toBe(text);
    });
  it("a longer word that holds the name is not masked in a view", () => {
    for (const [name, text] of [
      ["지수", "지수함수"],
      ["さくら", "さくらんぼ"],
      ["王明", "王明天"],
      ["สม", "ผมชอบส้มสมใจ ผสม สมชาย"],
      ["สม", "ไปที่สมไป"],
    ] as const) {
      const lens = party(npc("x", name, `shown_as: "${PILGRIM}"\n`));
      expect(lens.redact(text), text).toBe(text);
      expect(readBack(lens, text), text).toBe(text);
    }
    const som = party(npc("x", "สม", `shown_as: "${PILGRIM}"\n`));
    expect(som.redact("สมชาย สม")).toBe(`สมชาย ${PILGRIM}`);
  });
  it("a name of one character needs a word's edges, in the recap check too", () => {
    const wang = party(npc("w", "王", `shown_as: "${PILGRIM}"\n`));
    expect(wang.redact("王明来了。")).toBe("王明来了。");
    expect(refused(wang, "王明来了。")).toBe(false);
    expect(wang.redact("We met 王.")).toBe(`We met ${PILGRIM}.`);
  });
  it("a sight keeps a secret glued to a hidden name apart from the shown-as (stored sights)", () => {
    const lens = party(
      npc("x", "สมศรี", 'shown_as: "X"\n'),
      npc("hob", "Hob", 'secret:\n  code: "ทองคำ"\n'),
    );
    for (const [text, shown] of [
      ["สมศรีทองคำ", `X${HIDDEN}`],
      ["สมศรีทองคำ.", `X${HIDDEN}.`],
      [`สมศรี${ZWSP}ทองคำ`, `X${ZWSP}${HIDDEN}`],
    ] as const) {
      expect(lens.redact(text), text).toBe(shown);
      expect(readBack(lens, text), text).toBe(shown);
    }
  });
});

describe("a letter that looks like two Latin letters matches both", () => {
  const cases: [string, string][] = [
    ["Anna", "ΑΝΝΑ"],
    ["Nina", "ΝΙΝΑ"],
    ["Nike", "ΝΙΚΕ"],
    ["Tony", "ΤΟΝΥ"],
    ["Eve", `E${c(0x3bd)}e`],
    ["Luke", `L${c(0x3c5)}ke`],
    ["Bob", "ΒΟΒ"],
    ["Zeke", "ΖΕΚΕ"],
    ["Hana", "ΗΑΝΑ"],
  ];
  for (const [name, text] of cases)
    it(`${text} for ${name}`, () => {
      const lens = party(npc("x", name, `shown_as: "${PILGRIM}"\n`));
      expect(lens.redact(`We met ${text}.`)).toBe(`We met ${PILGRIM}.`);
      expect(refused(lens, `We met ${text}.`)).toBe(true);
    });
  it("a Greek name with ν is still found as written and in capitals", () => {
    const lens = party(npc("x", "Ελένη", `shown_as: "${PILGRIM}"\n`));
    expect(lens.redact("ΕΛΕΝΗ came.")).toBe(`${PILGRIM} came.`);
    expect(lens.redact("Ελένη came.")).toBe(`${PILGRIM} came.`);
  });
});

describe("a known name still shows beside a hidden one only as a whole word, as on main", () => {
  const MACRON_BELOW = c(0x331);
  const lens = party(
    npc("mara", "Mara", `shown_as: "${PILGRIM}"\n`),
    npc("other", `Mara${MACRON_BELOW}`),
  );
  it("as main's keep would, or written as the known name between word edges", () => {
    expect(lens.redact(`Mara${MACRON_BELOW} came.`)).toBe(
      `Mara${MACRON_BELOW} came.`,
    );
    expect(lens.redact(`_Mara${MACRON_BELOW}_ came.`)).toBe(
      `_${HIDDEN}${MACRON_BELOW}_ came.`,
    );
    expect(lens.redact(`Mara${MACRON_BELOW}_x came.`)).toBe(
      `${HIDDEN}${MACRON_BELOW}_x came.`,
    );
  });
});

describe("marks at the edges of a name", () => {
  it("a name that begins with a combining mark is found in a text", () => {
    const lens = party(npc("x", `${c(0x301)}Ide`, `shown_as: "${PILGRIM}"\n`));
    expect(lens.redact(`We met ${c(0x301)}Ide today.`)).toBe(
      `We met ${PILGRIM} today.`,
    );
  });
  it("a mark after a name stays, as on main", () => {
    for (const m of [c(0x489), c(0x20e3)])
      expect(ide.redact(`We met Ide${m} today.`)).toBe(
        `We met ${PILGRIM}${m} today.`,
      );
  });
});

describe("a secret written with a long s", () => {
  it("is hidden as written, and as the plain word where main's case-blind match read it so", () => {
    const lens = party(npc("hob", "Hob", 'secret:\n  code: "Iſ"\n'));
    // main's expression reads ſ as s without case (`is` as well): the views hide what main hid
    expect(lens.redact("It is here. Iſ.")).toBe(
      `It ${HIDDEN} here. ${HIDDEN}.`,
    );
  });
});

describe("check warns where a hidden name folds onto a word of another script or spelling", () => {
  for (const [name, text] of [
    ["Kai", "ο Νίκος και η Ελένη"],
    ["Weiss", "ich weiß es nicht"],
  ] as const)
    it(`${name} beside ${text}`, () => {
      const h = entity(npc("x", name, `shown_as: "${PILGRIM}"\n`)).header;
      expect(nameClashes([h], [text])(h)).toBe("HIDDEN_NAME_COMMON");
    });
});

// The third review of the fix (issue #68): each case main hid or refused and the second fix let
// through, with what the matching before #68 gave.
describe("marks before a match belong to the letter before them", () => {
  const VS16 = c(0xfe0f);
  it("a vowel sign of a name before a secret stays with the name", () => {
    const lens = party(
      npc("kamala", "कमला", 'shown_as: "a weaver"\n'),
      npc("hob", "Hob", 'secret:\n  code: "Zoë"\n'),
    );
    // main: `a weaver[hidden]`
    expect(lens.redact("कमलाZoë")).toBe(`a weaver${HIDDEN}`);
    expect(readBack(lens, "कमलाZoë")).toBe(`a weaver${HIDDEN}`);
  });
  it("the tone mark of a hidden Thai name before another hidden name", () => {
    const lens = party(
      npc("thi", "ที่", 'shown_as: "⟦0⟧"\n'),
      npc("rose", "Rose", 'shown_as: "⟦1⟧"\n'),
    );
    expect(lens.redact("ที่Rose")).toBe("⟦0⟧⟦1⟧");
    expect(readBack(lens, "ที่Rose")).toBe("⟦0⟧⟦1⟧");
  });
  it("a variation selector or a mark between a secret and a name keeps the secret's edge in a sight", () => {
    const CGJ = c(0x34f);
    // name, shown-as, secret, text, as a reply shows it, as a sight reads it back
    const cases: [string, string, string, string, string, string][] = [
      [
        "3PO",
        "the droid",
        "Zoë",
        `Zoë${VS16}3P${c(0x39f)}`,
        `${HIDDEN}${VS16}the droid`,
        `${HIDDEN}${VS16}the droid`,
      ],
      [
        "Tovy",
        "a tinker",
        "word",
        `pass: word${VS16}Tovy`,
        `pass: ${HIDDEN}${VS16}a tinker`,
        `pass: ${HIDDEN}${VS16}a tinker`,
      ],
      [
        "Tovy",
        "a tinker",
        "word",
        `Tovy${VS16}word`,
        `a tinker${VS16}${HIDDEN}`,
        `a tinker${VS16}${HIDDEN}`,
      ],
      [
        "Tovy",
        "a tinker",
        "word",
        `Tovy${CGJ}word`,
        `a tinker${CGJ}${HIDDEN}`,
        `a tinker${CGJ}${HIDDEN}`,
      ],
      [
        "Øyvind",
        "a sailor",
        "암호",
        `암호${VS16}Øyvind`,
        `${HIDDEN}${VS16}a sailor`,
        `${HIDDEN}${VS16}a sailor`,
      ],
      [
        "さくら",
        "a dancer",
        "ｱﾝﾀｹｯﾝ",
        `ｱﾝﾀｹｯﾝ${c(0x331)}さくら`,
        `${HIDDEN}${c(0x331)}a dancer`,
        `${HIDDEN}${c(0x331)}a dancer`,
      ],
      [
        "ｱﾝﾀｹｯﾝ",
        "⟦0⟧",
        "さくら",
        `ｱﾝﾀｹｯﾝ${c(0x331)}さくら`,
        `⟦0⟧${c(0x331)}${HIDDEN}`,
        `⟦0⟧${c(0x331)}${HIDDEN}`,
      ],
    ];
    for (const [name, shown, value, text, out, back] of cases) {
      const lens = party(
        npc("x", name, `shown_as: "${shown}"\n`),
        npc("hob", "Hob", `secret:\n  code: "${value}"\n`),
      );
      expect(lens.redact(text), text).toBe(out);
      expect(readBack(lens, text), text).toBe(back);
    }
  });
  it("a name's own leading mark after a letter: a sight keeps the name as written, the view hides both", () => {
    const lens = party(
      npc("kai", `${c(0x20e3)}Kai`, 'shown_as: "a smith"\n'),
      npc("hob", "Hob", 'secret:\n  code: "Iſ"\n'),
    );
    const text = `Iſ${c(0x20e3)}Kai came.`;
    expect(lens.redact(text)).toBe(`${HIDDEN}${c(0x20e3)}a smith came.`);
    // a sight is written as main writes it, `kai` (the id) a token that no name's stamp fits
    expect(readBack(lens, text)).toBe(`${HIDDEN}${c(0x20e3)}${HIDDEN} came.`);
    // where a word's edge stands before its own mark, the mark goes with the name, as on main
    const acute = party(npc("x", `${c(0x301)}Ide`, `shown_as: "${PILGRIM}"\n`));
    expect(acute.redact(`rosé${c(0x301, 0x301)}Ide`)).toBe(
      `rosé${c(0x301)}${PILGRIM}`,
    );
  });
  it("a name's own trailing joiner before a letter: a sight keeps the name as written", () => {
    const lens = party(
      npc("kamala", `कमला${c(0x34f)}`, 'shown_as: "a weaver"\n'),
      npc("hob", "Hob", 'secret:\n  code: "Nó"\n'),
    );
    const text = `कमला${c(0x34f)}Nó came.`;
    expect(lens.redact(text)).toBe(`a weaver${HIDDEN} came.`);
    expect(readBack(lens, text)).toBe(`a weaver${HIDDEN} came.`);
  });
  it("the next word keeps its own marks", () => {
    const ram = party(npc("ram", "राम", 'shown_as: "X"\n'));
    // main: `क्X`
    expect(ram.redact("क्राम")).toBe("क्X");
  });
  it("marks with nothing before them still go with the name", () => {
    // as on main, where the mark is no part of the name
    expect(ide.redact(`${c(0x20e3)}Ide came.`)).toBe(
      `${c(0x20e3)}${PILGRIM} came.`,
    );
    expect(ide.redact(`We met ${c(0x301)}Ide.`)).toBe(
      `We met ${c(0x301)}${PILGRIM}.`,
    );
  });
  it("a hidden name that differs from a learned one by a trailing joiner is hidden", () => {
    const CGJ = c(0x34f);
    const lens = knowing(
      [told("kamala", "कमला")],
      npc("kamala", "कमला", 'shown_as: "⟦0⟧"\n'),
      npc("other", `कमला${CGJ}`, 'shown_as: "⟦1⟧"\n'),
    );
    // main: `⟦1⟧'s`; the known name, as written, still shows
    expect(lens.redact(`कमला${CGJ}'s`)).toBe("⟦1⟧'s");
    expect(refused(lens, `कमला${CGJ}'s`)).toBe(true);
    expect(lens.redact("कमला's")).toBe("कमला's");
  });
});

describe("a match left as written hides no other match that begins inside it", () => {
  it("a word of a hidden name in lower case, read across an invisible character, before a secret", () => {
    const lens = party(
      npc("x", "Ekjwxdt Es", `shown_as: "${PILGRIM}"\n`),
      npc("hob", "Hob", 'secret:\n  code: "shi"\n'),
    );
    // `e`, a zero-width space and `s` read as the word `Es` of the name, in lower case: left
    const text = `the e${ZWSP}s${c(0x301)}hi${c(0x2122)}`;
    expect(lens.redact(text)).toBe(`the e${ZWSP}${HIDDEN}${c(0x2122)}`);
    expect(refused(lens, text)).toBe(true);
  });
});

describe("a known name the same as a hidden one but for its leading mark", () => {
  const KEYCAP = c(0x20e3);
  it("a known ⃣Kai beside a hidden ⃣Kai: hidden, as on main", () => {
    const lens = party(
      npc("x", `${KEYCAP}Kai`, 'shown_as: "⟦0⟧"\n'),
      npc("k", `${KEYCAP}Kai`),
    );
    expect(lens.redact(`x ${KEYCAP}Kai y`)).toBe(`x ${HIDDEN} y`);
    expect(readBack(lens, `x ${KEYCAP}Kai y`)).toBe(`x ${HIDDEN} y`);
    expect(refused(lens, `x ${KEYCAP}Kai y`)).toBe(true);
  });
  it("two entities named ́Ide, one learned through a claim: hidden, as on main", () => {
    const name = `${c(0x301)}Ide`;
    const lens = knowing(
      [told("y", name)],
      npc("x", name, 'shown_as: "⟦0⟧"\n'),
      npc("y", name, 'shown_as: "⟦1⟧"\n'),
    );
    expect(lens.redact(`x ${name} y`)).toBe(`x ${HIDDEN} y`);
    expect(readBack(lens, `x ${name} y`)).toBe(`x ${HIDDEN} y`);
    expect(refused(lens, `x ${name} y`)).toBe(true);
  });
});

describe("two-way letters", () => {
  it("check warns of a hidden name that a word of the campaign reads as through one", () => {
    for (const [name, word] of [
      ["Eva", "ένα"],
      ["Nai", "ναι"],
      ["Nun", "νυν"],
      ["Hun", "ηυν"],
    ] as const) {
      const h = entity(npc("x", name, `shown_as: "${PILGRIM}"\n`)).header;
      expect(nameClashes([h], [`ο ${word} λόγος`])(h), name).toBe(
        "HIDDEN_NAME_COMMON",
      );
      expect(
        party(npc("x", name, `shown_as: "${PILGRIM}"\n`)).redact(word),
      ).toBe(HIDDEN);
      const other = entity(npc("y", word, "")).header;
      expect(nameClashes([h, other], [])(h), name).toBe("HIDDEN_NAME_COMMON");
    }
  });
  it("a word that reads as two hidden names of different entities reads [hidden], whichever comes first", () => {
    const nina = npc("nina", "Nina", 'shown_as: "⟦0⟧"\n');
    const vina = npc("vina", "Vina", 'shown_as: "⟦1⟧"\n');
    for (const lens of [party(nina, vina), party(vina, nina)]) {
      const text = `We met ${c(0x39d)}ina.`;
      expect(lens.redact(text)).toBe(`We met ${HIDDEN}.`);
      expect(readBack(lens, text)).toBe(`We met ${HIDDEN}.`);
      expect(lens.redact("Nina met Vina.")).toBe("⟦0⟧ met ⟦1⟧.");
    }
  });
});
