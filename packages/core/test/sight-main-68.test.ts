// Issue #68: a stored sight is written exactly as the matching before #68 wrote it (Lens.tokenize),
// and the branch's redact, which reads it back, hides at least what main's does. Each case is a
// text the fourth review's fuzzer found the branch hiding less than main on: `main` is what main's
// lens shows of it, `now` what this one does (the same, or more).
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { recapChecker } from "../src/commands/recap.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { resolveNames } from "../src/sight/sight.ts";
import { makeLens } from "../src/views/lens.ts";
import { makeLens as mainMakeLens } from "./main68/lens.ts";
import { budget, fastest, skipTiming } from "./timing.ts";

const yaml = (s: string) => JSON.stringify(s);
/** A hidden entity is `name`, or `name|alias|alias`, with `@id` for an id; every one is shown as `shown`. */
const world = (hidden: string[], secrets: string[], shown: string) => {
  const texts = [
    '---\nbardo: character\nid: oda\nname: "Oda"\nat: road\n---\n',
    '---\nbardo: place\nid: road\nname: "Road"\n---\n',
    ...hidden.map((h, i) => {
      const [spec = "", id = `npc-${i}`] = h.split("@");
      const [name = "", ...aliases] = spec.split("|");
      const more =
        aliases.length > 0 ? `aliases: ${JSON.stringify(aliases)}\n` : "";
      return `---\nbardo: npc\nid: ${id}\nname: ${yaml(name)}\n${more}shown_as: ${yaml(shown)}\nat: road\n---\n`;
    }),
    `---\nbardo: npc\nid: keeper\nname: "Keeper"\nat: road\nsecret:\n${secrets.map((v, i) => `  s${i}: ${yaml(v)}\n`).join("")}---\n`,
  ];
  return {
    config: { ...defaultConfig("T"), party: ["oda"] },
    entities: new Map(
      texts.map((t) => {
        const { header, body } = parseEntityFile(t);
        if (!header) throw new Error(`no header: ${t}`);
        return [
          header.id,
          { path: `npcs/${header.id}.md`, header, body },
        ] as const;
      }),
    ),
    claims: [],
  };
};

const CASES: {
  what: string;
  hidden: string[];
  secrets: string[];
  shown: string;
  text: string;
  main: string;
  now: string;
  /** What a sight reads back as, where that is not `now`. */
  back?: string;
}[] = [
  {
    what: "a variation selector between a name and a secret that begins with #",
    hidden: ["Ide"],
    secrets: ["#42 vault"],
    shown: "a hooded pilgrim",
    text: "Ide\ufe0f#42 vault",
    main: "a hooded pilgrim\ufe0f[hidden]",
    now: "a hooded pilgrim\ufe0f[hidden]",
  },
  {
    what: "a variation selector before a curly-quoted secret",
    hidden: ["Ide"],
    secrets: ["\u201cBlackfang\u201d"],
    shown: "a hooded pilgrim",
    text: "Ide\ufe0f\u201cBlackfang\u201d",
    main: "a hooded pilgrim\ufe0f[hidden]",
    now: "a hooded pilgrim\ufe0f[hidden]",
  },
  {
    what: "a secret ending in a symbol, a mark, then the name",
    hidden: ["Ide"],
    secrets: ["key\ud83d\udd11"],
    shown: "a hooded pilgrim",
    text: "key\ud83d\udd11\u0331Ide",
    main: "[hidden]\u0331a hooded pilgrim",
    now: "[hidden]\u0331a hooded pilgrim",
  },
  {
    what: "a bracketed secret, a mark, then the name",
    hidden: ["Ide"],
    secrets: ["(vault)"],
    shown: "a hooded pilgrim",
    text: "(vault)\u0301Ide",
    main: "[hidden]\u0301a hooded pilgrim",
    now: "[hidden]\u0301a hooded pilgrim",
  },
  {
    what: "circled letters of a hidden name before a Greek secret",
    hidden: ["Hun"],
    secrets: ["\u0399\u03c9\u03ac\u03bd\u03bd\u03b1"],
    shown: "a tinker",
    text: "\u24bd\u24ca\u24c3\u0399\u03c9\u03ac\u03bd\u03bd\u03b1",
    main: "\u24bd\u24ca\u24c3[hidden]",
    now: "a tinker[hidden]",
  },
  {
    what: "circled letters of a hidden name before a secret",
    hidden: ["Hun"],
    secrets: ["fireopal"],
    shown: "a tinker",
    text: "\u24bd\u24ca\u24c3fireopal",
    main: "\u24bd\u24ca\u24c3[hidden]",
    now: "a tinker[hidden]",
  },
  {
    what: "circled letters and an underscore before a Greek secret",
    hidden: ["Ide"],
    secrets: ["\u0399\u03c9\u03b1\u03bd\u03bd\u03b1"],
    shown: "a hooded pilgrim",
    text: "\u24d8\u24b9\u24d4_\u0399\u03c9\u03b1\u03bd\u03bd\u03b1",
    main: "\u24d8\u24b9\u24d4_[hidden]",
    now: "[hidden]_[hidden]",
  },
  {
    what: "an accent and a mark under a name's last letter, then a secret",
    hidden: ["Kai"],
    secrets: ["vault"],
    shown: "a tinker",
    text: "Kai\u0301\u0331vault",
    main: "Ka\u00ed\u0331[hidden]",
    now: "a tinker\u0331[hidden]",
  },
  {
    what: "an accent and a mark under a name's last letter, then a bracketed secret",
    hidden: ["Ide"],
    secrets: ["(vault)"],
    shown: "a hooded pilgrim",
    text: "Ide\u0301\u0331(vault)",
    main: "Id\u00e9\u0331[hidden]",
    now: "a hooded pilgrim\u0331[hidden]",
  },
  {
    what: "a Thai vowel mark between a name and a secret, an alias after",
    hidden: ["Elena|42"],
    secrets: ["fire-opal"],
    shown: "a tinker",
    text: "Elena\u0e31fire-opal,42",
    main: "a tinker\u0e31[hidden],a tinker",
    now: "a tinker\u0e31[hidden],a tinker",
  },
  {
    what: "a Cyrillic letter, a variation selector and a Devanagari name before a secret",
    hidden: ["\u0915\u092e\u0932\u093e"],
    secrets: ["\u01c5uro"],
    shown: "a tinker",
    text: "\u0435\ufe00\u0915\u092e\u0932\u093e\u01c5uro",
    main: "\u0435\ufe00a tinker[hidden]",
    now: "\u0435\ufe00a tinker[hidden]",
  },
  {
    what: "a joiner mark between a name and a secret that begins with #",
    hidden: ["V\u03bd"],
    secrets: ["#ak\u03b7"],
    shown: "a tinker",
    text: "V\u03bd\u034f#ak\u03b7'v\u03bd",
    main: "a tinker\u034f[hidden]'[hidden]",
    now: "a tinker\u034f[hidden]'[hidden]",
  },
  {
    what: "a name that begins with an acute accent, written as it is",
    hidden: ["\u0301U"],
    secrets: [],
    shown: "a tinker",
    text: "\u0301U",
    main: "a tinker",
    now: "a tinker",
  },
  {
    what: "a name that begins with an acute accent, a longer one",
    hidden: ["\u0301To"],
    secrets: [],
    shown: "a tinker",
    text: "\u0301To",
    main: "a tinker",
    now: "a tinker",
  },
  {
    what: "a name that begins with an enclosing keycap",
    hidden: ["\u20e3\u0397"],
    secrets: [],
    shown: "a tinker",
    text: "\u20e3\u0397",
    main: "a tinker",
    now: "a tinker",
  },
  {
    what: "an alias that begins with a grave accent",
    hidden: ["Zo\u00eb|\u03002"],
    secrets: [],
    shown: "a tinker",
    text: "\u03002",
    main: "a tinker",
    now: "a tinker",
  },
  {
    what: "a name of one combining mark",
    hidden: ["\u0308"],
    secrets: [],
    shown: "a tinker",
    text: "x \u0308 y",
    main: "x a tinker y",
    now: "x a tinker y",
  },
  {
    what: "a name that begins with a keycap, written twice, then glued",
    hidden: ["\u20e3\u0397"],
    secrets: [],
    shown: "a tinker",
    text: "zq0 \u20e3\u0397\ufe0f\ufe0f\u20e3\u0397,\u20e3\u200b\u0397",
    main: "zq0 a tinker\ufe0f\ufe0fa tinker,\u20e3\u200b\u0397",
    now: "zq0 a tinker\ufe0f\ufe0fa tinker,\u20e3\u200b\u0397",
  },
  {
    what: "a name that ends with a joiner, twice in a row",
    hidden: ["Ide\u034f"],
    secrets: [],
    shown: "⟦0⟧",
    text: "Ide\u034fIde\u034f x",
    main: "⟦0⟧⟦0⟧ x",
    now: "⟦0⟧⟦0⟧ x",
  },
  {
    what: "a name that begins with an acute accent, right after a secret",
    hidden: ["\u0301Ide"],
    secrets: ["cssvpj"],
    shown: "a tinker",
    text: "x cssvpj\u0301Ide x",
    main: "x [hidden]a tinker x",
    now: "x [hidden]a tinker x",
  },
  {
    what: "a name that begins with a mark, whose key is also a secret value's",
    hidden: ["\u0301To"],
    secrets: ["Tô"],
    shown: "⟦0⟧",
    text: "x \u0301To x",
    main: "x ⟦0⟧ x",
    now: "x ⟦0⟧ x",
  },
];

describe("fourth review: a sight is written as main writes it, and read back hiding what main hid", () => {
  for (const c of CASES) {
    const w = world(c.hidden, c.secrets, c.shown);
    const main = mainMakeLens({ kind: "party" }, w);
    const now = makeLens({ kind: "party" }, w);
    describe(c.what, () => {
      it("main shows what the case says", () => {
        expect(main.redact(c.text)).toBe(c.main);
      });
      it("redact hides what main hid", () => {
        expect(now.redact(c.text)).toBe(c.now);
      });
      it("tokenize writes the bytes main writes", () => {
        expect(now.tokenize(c.text)).toBe(main.tokenize(c.text));
      });
      it("tokenize, resolveNames and redact hide what main's read back hid", () => {
        expect(now.redact(resolveNames(now.tokenize(c.text), now))).toBe(
          c.back ?? c.now,
        );
      });
    });
  }
});

describe("fourth review: names with two-way letters stay fast", () => {
  it("500 names of one length that hold Ν, Υ or Η, in 200 KB of words that read as some of them", () => {
    // main took about 1 ms, the first fix about 1.5 s (a scan of every name of the length per word)
    let seed = 42;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const pick = (letters: string) =>
      letters.charAt(Math.floor(next() * letters.length));
    const names = new Set<string>();
    while (names.size < 500)
      names.add(
        `${pick("ΝΥΗνυηnvuyh")}${pick("ΝΥΗνυηnvuyh")}${pick("ΝΥΗνυηnvuyh")}${pick("aαe")}`,
      );
    const lens = makeLens({ kind: "party" }, world([...names], [], "a tinker"));
    const text = "ΝΥΗα ".repeat(40_000);
    // measured at about 0.1 s; the limit leaves room for a slow runner
    if (!skipTiming)
      expect(fastest(() => lens.redact(text))).toBeLessThan(budget(1000));
  });
});

// The fifth review: a known entity whose name is a fold-variant of a hidden one, and a secret
// value that is a word of it. The branch's first matching left the known name, and with it the
// secret word main hid. A view now runs main's matching first.
describe("fifth review: a view never shows what main hid (known name, hidden variant, secret word)", () => {
  const C = (...n: number[]) => String.fromCodePoint(...n);
  // [what, hidden (name|alias..), known entity names, secrets, text]
  const REPROS: [string, string[], string[], string[], string][] = [
    [
      "alias Marà Vell",
      ["Keeper2|Marà Vell"],
      ["Mara Vell"],
      ["Mara"],
      "Mara Vell",
    ],
    [
      "alias MARA V्ELL",
      ["Keeper2|MARA V\u094dELL"],
      ["Mara Vell"],
      ["Mara"],
      "Mara Vell",
    ],
    [
      "alias Ｍara Vell",
      ["Keeper2|Ｍara Vell"],
      ["Mara Vell"],
      ["Mara"],
      "Mara Vell",
    ],
    [
      "alias Cyrillic Mаra Vell",
      ["Keeper2|M\u0430ra Vell"],
      ["Mara Vell"],
      ["Mara"],
      "Mara Vell",
    ],
    [
      "hidden Mara Vell, known mara véll",
      ["Mara Vell"],
      ["mara véll"],
      ["mara"],
      "mara véll",
    ],
    [
      "class B: hidden IDÉ, known Ide Kai",
      ["IDÉ@ide"],
      ["Ide Kai"],
      [],
      "Ide Kai",
    ],
  ];
  for (const [what, hidden, known, secrets, text] of REPROS) {
    const base = world(hidden, secrets, "a stranger");
    const extra = known.map((n, i) =>
      parseEntityFile(
        `---\nbardo: npc\nid: known-${i}\nname: ${yaml(n)}\nat: road\n---\n`,
      ),
    );
    for (const x of extra)
      if (x.header)
        (base.entities as Map<string, unknown>).set(x.header.id, {
          path: `npcs/${x.header.id}.md`,
          header: x.header,
          body: x.body,
        });
    const main = mainMakeLens({ kind: "party" }, base);
    const now = makeLens({ kind: "party" }, base);
    describe(what, () => {
      it("redact hides at least what main hid", () => {
        const m = main.redact(text);
        expect(m).not.toBe(text);
        expect(now.redact(text)).toBe(m);
      });
      it("read-back hides at least what main hid", () => {
        const back = now.redact(resolveNames(now.tokenize(text), now));
        expect(back).toBe(
          main.redact(resolveNames(main.tokenize(text), main as never)),
        );
      });
      it("the recap check refuses what main's does", () => {
        const check = (l: typeof now) =>
          recapChecker({ terms: [], prose: [], party: [] }, l)(text)?.hidden;
        expect(check(now)).toBe(true);
      });
      it("redact is idempotent", () => {
        const once = now.redact(text);
        expect(now.redact(once)).toBe(once);
      });
    });
  }
  it("a retired protection of a variant, a learned entity and a secret word", () => {
    const w = world([], ["Mara"], "x");
    const k = parseEntityFile(
      `---\nbardo: npc\nid: known-0\nname: "Mara Vell"\nat: road\n---\n`,
    );
    (w.entities as Map<string, unknown>).set("known-0", {
      path: "npcs/known-0.md",
      header: k.header,
      body: k.body,
    });
    const retired = [
      {
        id: "gone",
        names: [`${C(0x1e3e)}ARA V${C(0x301)}ELL`],
        shownAs: "旅人",
        secrets: ["Mara"],
      },
    ];
    const main = mainMakeLens({ kind: "party" }, { ...w, retired });
    const now = makeLens({ kind: "party" }, { ...w, retired });
    for (const text of ["Mara Vell", "Mara"])
      expect(now.redact(text)).toBe(main.redact(text));
    expect(now.redact("Mara Vell")).not.toContain("Mara");
  });
});
