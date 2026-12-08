// Issue #68: reading names and secrets through their skeleton must never hide less than origin/main
// did. Each property runs main's old matching (a frozen copy in ./main68, never changed) beside the
// current code on the same input and asserts: every character main's view replaced is still
// replaced, every recap main refused is still refused, every "GM only" line main recognised is
// still recognised, and every lines-and-veils hit main gave is still given. The inputs put
// invisible, control and compatibility characters before, after and inside names, look-alike
// letters of other scripts with combining marks, pointed Arabic and Hebrew, Thai with ZWSP,
// Korean particles after names, names and secrets that begin with a combining mark, known names
// with a mark that composes with nothing, final sigma and long s. Since the third review: names
// ending in a vowel sign or a tone mark glued to another name or a secret, a secret and a name with
// a variation selector or a mark between them, known and learned names equal to a hidden name that
// begins with a mark or differing from one by a combining grapheme joiner, and shown-as that begin
// or end with a Latin letter, so a sight read back puts a letter right beside what follows it; a
// sight written by either side is read back by both.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { recapChecker } from "../src/commands/recap.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { type Claim, nameStamp } from "../src/knowledge/knowledge.ts";
import { type Limit, lineWarnings } from "../src/safety/limits.ts";
import { gmOnlyLines } from "../src/secrets.ts";
import { resolveNames } from "../src/sight/sight.ts";
import { caseless, fold, foldOf, SEAM } from "../src/skeleton.ts";
import { escapeRe, stripControl } from "../src/text.ts";
import {
  type Lens,
  MIN_REDACTED,
  makeLens,
  PROTOCOL_WORDS,
  secretFit,
} from "../src/views/lens.ts";
import type { Entity } from "../src/world.ts";
import { makeLens as mainMakeLens } from "./main68/lens.ts";
import { lineWarnings as mainLineWarnings } from "./main68/limits.ts";
import {
  readAs as mainReadAs,
  recapChecker as mainRecapChecker,
} from "./main68/recap.ts";
import { gmOnlyLines as mainGmOnlyLines } from "./main68/secrets.ts";

// core has no process: a longer campaign sets BARDO_DIFF_RUNS, and a replay BARDO_DIFF_SEED, through
// the global the runner has
const env = (
  globalThis as { process?: { env: Record<string, string | undefined> } }
).process?.env;
const RUNS = Number(env?.BARDO_DIFF_RUNS ?? 500);
const SEED =
  env?.BARDO_DIFF_SEED === undefined
    ? {}
    : { seed: Number(env.BARDO_DIFF_SEED) };
const TIME = 15_000 + RUNS * 30;
const c = (...codes: number[]) => String.fromCodePoint(...codes);
const pick = (codes: readonly number[]) =>
  fc.constantFrom(...codes).map((n) => c(n));

/** Characters a reader does not see, controls among them. */
const INVISIBLE = [
  0x200b, 0x200c, 0x200d, 0x2060, 0xad, 0xfe0f, 0xe0041, 0x34f, 0x61c, 0x200e,
  0x2028, 0x2029, 0x0b, 0x85, 0x0d, 0x1b, 0x3164, 0xfeff, 0x180e, 0x7f,
];
/** Compatibility characters: symbols that read as letters, full-width forms, spaces. */
const COMPAT = [
  0x2122, 0x2120, 0x2116, 0x338f, 0x2100, 0xfb01, 0xff3f, 0xff0e, 0xff0c,
  0x2460, 0xa0, 0x2003, 0x24b6, 0x1d400, 0xbd, 0x2032, 0x3000,
];
const MARKS = [0x301, 0x308, 0x336, 0x323, 0x30a, 0x327, 0x302, 0x331];
/** Enclosing and other marks that stand on whatever comes before them. */
const ODD_MARKS = [0x489, 0x20e3, 0x20dd];
/** Korean particles, written right after a name. */
const PARTICLES = ["을", "를", "가", "는", "이", "의", "에게"];
const POINTS = [0x64e, 0x64f, 0x650, 0x651, 0x652, 0x5b0, 0x5b4, 0x5b8, 0x5bc];
/** Look-alikes of a Latin letter, by the letter, from main's tables and the confusables. */
const LOOKS: Readonly<Record<string, readonly number[]>> = {
  a: [0x430, 0x3b1],
  b: [0x432, 0x3b2],
  c: [0x441],
  d: [0x501],
  e: [0x435, 0x3b5],
  g: [0x261, 0x50d],
  h: [0x43d, 0x4bb, 0x3b7],
  i: [0x456, 0x3b9],
  j: [0x458],
  k: [0x43a, 0x3ba],
  l: [0x4cf, 0x49, 0x196, 0x1c0],
  m: [0x43c, 0x3bc],
  n: [0x578, 0x3bd, 0x3b7, 0x274],
  o: [0x43e, 0x3bf, 0x585, 0x2c9f, 0x1d0f],
  p: [0x440, 0x3c1],
  q: [0x51b],
  s: [0x455, 0x17f],
  t: [0x442, 0x3c4],
  u: [0x3c5, 0x57d],
  v: [0x3bd],
  w: [0x51d],
  x: [0x445, 0x3c7],
  y: [0x443, 0x3b3, 0x4af, 0x3c5, 0x28f],
  A: [0x410, 0x391],
  B: [0x412, 0x392],
  C: [0x421],
  E: [0x415, 0x395],
  H: [0x41d, 0x397],
  I: [0x406, 0x399, 0x4c0],
  J: [0x408],
  K: [0x41a, 0x39a],
  M: [0x41c, 0x39c],
  N: [0x39d],
  O: [0x41e, 0x39f, 0x2c9e],
  P: [0x420, 0x3a1],
  S: [0x405],
  T: [0x422, 0x3a4],
  V: [0x39d],
  X: [0x425, 0x3a7],
  Y: [0x3a5, 0x4ae],
  Z: [0x396],
  σ: [0x3c2],
  ς: [0x3c3],
};
/** Old Cyrillic letter forms (U+1C80 to U+1C88), by the letter they are a form of. */
const OLD_FORMS: Readonly<Record<string, number>> = {
  в: 0x1c80,
  д: 0x1c81,
  о: 0x1c82,
  с: 0x1c83,
  т: 0x1c84,
  ъ: 0x1c86,
  ѣ: 0x1c87,
};

/** One code point as a reader may meet it: as written, in the other case, marked, wide or a look-alike. */
const charVariant = (ch: string): fc.Arbitrary<string> => {
  const ways: fc.Arbitrary<string>[] = [
    fc.constant(ch),
    fc.constant(ch),
    fc.constant(ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()),
    pick(MARKS).map((m) => ch + m),
    pick(POINTS).map((m) => ch + m),
  ];
  const code = ch.codePointAt(0) ?? 0;
  if (code > 0x20 && code < 0x7f) ways.push(fc.constant(c(code + 0xfee0)));
  // circled (U+24B6, U+24D0) and parenthesized (U+249C) letters: symbols that read as letters
  if (/^[A-Z]$/.test(ch)) ways.push(fc.constant(c(code - 0x41 + 0x24b6)));
  if (/^[a-z]$/.test(ch))
    ways.push(
      fc.constant(c(code - 0x61 + 0x24d0)),
      fc.constant(c(code - 0x61 + 0x249c)),
    );
  const looks = LOOKS[ch];
  if (looks)
    ways.push(
      pick(looks),
      pick(looks).chain((l) => pick(MARKS).map((m) => l + m)),
    );
  const old = OLD_FORMS[ch.toLowerCase()];
  if (old !== undefined) ways.push(fc.constant(c(old)));
  return fc.oneof(...ways);
};
/** A word as a reader may meet it, with invisible characters between its letters now and then. */
const variant = (word: string): fc.Arbitrary<string> =>
  fc
    .tuple(
      ...Array.from(word, (ch) =>
        fc.tuple(
          charVariant(ch),
          fc.oneof(
            { weight: 4, arbitrary: fc.constant("") },
            { weight: 1, arbitrary: pick(INVISIBLE) },
          ),
        ),
      ),
    )
    .map((parts) =>
      parts.map(([l, z], i) => (i === parts.length - 1 ? l : l + z)).join(""),
    );
/** What may stand right before or after a name: nothing, a space, an invisible, a compatibility or a mark. */
const edge = fc.oneof(
  { weight: 3, arbitrary: fc.constant(" ") },
  { weight: 1, arbitrary: fc.constant("") },
  { weight: 2, arbitrary: pick(INVISIBLE) },
  { weight: 2, arbitrary: pick(COMPAT) },
  { weight: 1, arbitrary: pick(MARKS) },
  { weight: 1, arbitrary: pick(ODD_MARKS) },
  { weight: 2, arbitrary: fc.constantFrom(...PARTICLES) },
  { weight: 1, arbitrary: fc.constantFrom("_", ".", ",", "-", "'s", "\n") },
);

const OTHER_NAMES = [
  "Νίκος",
  "Ελένη",
  "Иван",
  "Вера",
  "Արամ",
  "خالد",
  "דוד",
  "สมชาย",
  "Trần Ân",
  "Tô",
  "Rose",
  "Kai",
  "Ide",
  "Eve",
  "Luke",
  "Mara Vell",
  "Zoë Brontë",
  "Jose",
  "End",
  "김민준",
  "지수",
  "\u0301Ide",
  "Νικος",
  "Mara",
  "Anna",
  "Nina",
  "Tony",
  "Bob",
  "Zeke",
  // a vowel sign or a tone mark at the end, glued to what follows in a text
  "कमला",
  "ที่",
  "สมศรี",
  "3PO",
  "Tovy",
  "Øyvind",
  "さくら",
  "ｱﾝﾀｹｯﾝ",
  "\u20e3Kai",
  // names that begin with a mark, and a name of nothing but marks and invisibles
  "\u0301U",
  "\u0301To",
  "\u20e3Η",
  "\u00302",
  "\u0308\u0301",
  "\u0308",
  "Hun",
  "Elena",
  "42",
  "Ιωάννα",
  // a known or learned name but for a combining grapheme joiner
  "कमला\u034f",
  "Ide\u034f",
];
const latinName = fc
  .tuple(
    fc.stringMatching(/^[a-z]{2,7}$/),
    fc.option(fc.stringMatching(/^[a-z]{2,6}$/), { nil: undefined }),
  )
  .map(([a, b]) =>
    [a, b]
      .filter((w) => w !== undefined)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" "),
  );
const name = fc.oneof(latinName, fc.constantFrom(...OTHER_NAMES));
const SECRETS = [
  "Códe",
  "Dáta",
  "Hídden",
  "Nó",
  "Tô",
  "Ás",
  "Ångström",
  "Acme",
  "black-sigil",
  "vomit",
  "Iſ",
  "\u0301Acme",
  "Zoë",
  "ทองคำ",
  "암호",
  "word",
  "ｱﾝﾀｹｯﾝ",
  "さくら",
  // edged by punctuation or symbols, hyphenated, in Greek and in two-way letters
  "#42 vault",
  "“Blackfang”",
  "key🔑",
  "(vault)",
  "fire-opal",
  "fireopal",
  "vault",
  "Ιωάννα",
  "Ιωαννα",
  "ΝΥΗα",
];
const secret = fc.oneof(
  fc.stringMatching(/^[a-z]{2,8}$/),
  fc.constantFrom(...SECRETS),
);
const FILLER = [
  "the",
  "오늘",
  "to",
  "an",
  "An",
  "code",
  "data",
  "rosé",
  "και",
  "and",
  "went",
  "home",
  "To",
  "was",
  "here",
  "tools",
  "Idé",
  "is",
  "It is",
  "만났다",
  "王明",
];

interface Setup {
  readonly hidden: readonly string[];
  readonly secrets: readonly string[];
  readonly known: readonly string[];
  /** The hidden names the party has learned, by their place in `hidden`. */
  readonly learned: readonly number[];
  /** What each shown-as has before and after its number: a Latin letter or nothing. */
  readonly around: readonly [string, string];
  /** Whether every hidden entity is shown as the same thing. */
  readonly same: boolean;
}
/** A Latin letter no generated text holds, so a shown-as is told from the text around it. */
const LATIN = "\ua757";
const setup: fc.Arbitrary<Setup> = fc.record({
  hidden: fc.uniqueArray(name, { minLength: 1, maxLength: 3 }),
  secrets: fc.uniqueArray(secret, { maxLength: 2 }),
  known: fc.uniqueArray(
    fc.constantFrom(
      "Idé",
      "Rosé Marin",
      "Véll",
      "Hob",
      "Mara\u0331",
      "Ide\u0331",
      "ΝΙΚΟΣ",
      "\u20e3Kai",
      "\u0301Ide",
      "कमला",
      "Ide",
    ),
    { maxLength: 2 },
  ),
  learned: fc.uniqueArray(fc.nat(2), { maxLength: 2 }),
  around: fc.tuple(fc.constantFrom("", LATIN), fc.constantFrom("", LATIN)),
  same: fc.boolean(),
});
const learnedOf = (s: Setup) => s.learned.filter((i) => i < s.hidden.length);
const yaml = (s: string) => JSON.stringify(s);
const entities = (s: Setup): Map<string, Entity> => {
  const texts = [
    '---\nbardo: character\nid: oda\nname: "Oda"\nat: road\n---\n',
    '---\nbardo: place\nid: road\nname: "Road"\n---\n',
    ...s.hidden.map(
      (n, i) =>
        `---\nbardo: npc\nid: npc-${i}\nname: ${yaml(n)}\nshown_as: "${s.around[0]}⟦${s.same ? 0 : i}⟧${s.around[1]}"\nat: road\n---\n`,
    ),
    ...s.known.map(
      (n, i) =>
        `---\nbardo: npc\nid: known-${i}\nname: ${yaml(n)}\nat: road\n---\n`,
    ),
    `---\nbardo: npc\nid: keeper\nname: "Keeper"\nat: road\nsecret:\n${s.secrets.map((v, i) => `  s${i}: ${yaml(v)}\n`).join("")}---\n`,
  ];
  return new Map(
    texts.map((t) => {
      const { header, body } = parseEntityFile(t);
      if (!header) throw new Error(`no header: ${t}`);
      return [
        header.id,
        { path: `npcs/${header.id}.md`, header, body },
      ] as const;
    }),
  );
};
/** Oda has learned the name of each hidden entity of `s.learned`. */
const claims = (s: Setup): Claim[] =>
  learnedOf(s).map((i) => ({
    id: `k_${i}`,
    holder: "oda",
    about: { kind: "name", id: `npc-${i}` },
    mode: "told",
    aware: true,
    state: "active",
    source: { kind: "event", ref: "ev-1" },
    sourceRevision: 1,
    at: 1,
    secret: false,
    named: nameStamp(s.hidden[i] ?? ""),
  }));
const world = (s: Setup) => ({
  config: { ...defaultConfig("T"), party: ["oda"] },
  entities: entities(s),
  claims: claims(s),
});
const lenses = (s: Setup) => {
  const w = world(s);
  return {
    main: mainMakeLens({ kind: "party" }, w) as unknown as Lens,
    now: makeLens({ kind: "party" }, w),
  };
};
/**
 * What may stand between two words glued together: nothing, a variation selector, a joiner, a
 * mark, a vowel sign, a voiced-sound mark, a zero-width or a bidi or a soft-hyphen character.
 */
const GLUES = [
  0xfe0f, 0xfe00, 0x34f, 0x20e3, 0xe31, 0x93e, 0x3099, 0x301, 0x331, 0x200d,
  0x200b, 0x2060, 0x200f, 0xad,
];
const glue = fc.oneof(
  { weight: 2, arbitrary: fc.constant("") },
  { weight: 5, arbitrary: pick(GLUES) },
  {
    weight: 1,
    arbitrary: pick(MARKS).chain((m) => pick(INVISIBLE).map((z) => m + z)),
  },
  {
    weight: 1,
    arbitrary: fc.tuple(pick(GLUES), pick(GLUES)).map(([a, b]) => a + b),
  },
  { weight: 1, arbitrary: fc.constantFrom(",", "-", "_", ".", " ") },
);
/**
 * A text with variants of the setup's names, their words and its secrets, each with its edges,
 * and now and then two of them glued together, as written or in a variant.
 */
const textFor = (s: Setup): fc.Arbitrary<string> => {
  const words = [
    ...s.hidden,
    ...s.hidden.flatMap((n) => n.split(" ")),
    ...s.secrets,
    ...s.known,
  ];
  const word = fc.constantFrom(...words);
  const either = word.chain((w) => fc.oneof(fc.constant(w), variant(w)));
  const piece = fc.oneof(
    {
      weight: 3,
      arbitrary: fc
        .tuple(fc.constantFrom(...FILLER), edge, word.chain(variant), edge)
        .map(([f, a, v, b]) => `${f}${a}${v}${b}`),
    },
    {
      weight: 2,
      arbitrary: fc
        .tuple(fc.constantFrom("", ...FILLER), either, glue, either, edge)
        .map(([f, v, g, w, b]) => `${f}${v}${g}${w}${b}`),
    },
    // a name or a value alone, then with a glue and an edge on either side
    {
      weight: 1,
      arbitrary: fc
        .tuple(glue, either, glue)
        .map(([a, v, b]) => `${a}${v}${b}`),
    },
    {
      weight: 2,
      arbitrary: fc
        .tuple(either, glue, either, glue, either)
        .map(([a, g, b, h, d]) => `${a}${g}${b}${h}${d}`),
    },
  );
  return fc
    .array(piece, { minLength: 1, maxLength: 4 })
    .map((pieces) => pieces.map((p, i) => `zq${i} ${p}`).join(" "));
};

const REP = /\[hidden\]|\ua757?⟦\d+⟧\ua757?/gu;
/**
 * The characters of `text` (NFC) that `out` replaced, `out` being `text` with spans replaced by
 * `[hidden]` or a shown-as `⟦n⟧`: null when `out` is not such a rewrite of it. Where a literal
 * between two replacements can be read at more than one place (a space inside a name), the
 * reading that replaced the fewest characters, or, given `toCover`, the most of those: what main
 * replaced is read the first way and what the branch did the second, so a reading made up cannot
 * count against the branch.
 */
export function replaced(
  text: string,
  out: string,
  toCover?: ReadonlySet<number>,
): Set<number> | null {
  const t = text.normalize("NFC");
  const lits = out.split(REP);
  const first = lits[0] ?? "";
  if (!t.startsWith(first)) return null;
  if (lits.length === 1) return first === t ? new Set() : null;
  const score = (span: number[]) =>
    toCover === undefined
      ? -span.length
      : span.filter((i) => toCover.has(i)).length * 1e6 + span.length;
  const memo = new Map<number, number[] | null>();
  const go = (k: number, end: number): number[] | null => {
    const id = k * (t.length + 1) + end;
    if (memo.has(id)) return memo.get(id) ?? null;
    let best: number[] | null = null;
    if (k === lits.length) best = end === t.length ? [] : null;
    else {
      const lit = lits[k] ?? "";
      const last = k === lits.length - 1;
      for (
        let p = last ? t.length - lit.length : t.indexOf(lit, end + 1);
        p > end && p >= 0;
        p = last || p >= t.length ? -1 : t.indexOf(lit, p + 1)
      ) {
        if (!t.startsWith(lit, p)) continue;
        const rest = go(k + 1, p + lit.length);
        if (rest === null) continue;
        const all = [
          ...Array.from({ length: p - end }, (_, i) => end + i),
          ...rest,
        ];
        if (best === null || score(all) > score(best)) best = all;
      }
    }
    memo.set(id, best);
    return best;
  };
  const r = go(1, first.length);
  return r === null ? null : new Set(r);
}

/** A sight `writer` kept of `text`, read back by `reader` (by default the writer). */
const readBack = (writer: Lens, text: string, reader: Lens = writer) =>
  reader.redact(resolveNames(writer.tokenize(text), reader));

/** A name or value as written, as lens.ts compares it. */
const written = (t: string) => stripControl(t).normalize("NFC").toLowerCase();
/** The key a name or value is searched for by, as lens.ts makes it. */
const keyOf = (t: string) => fold(t).replace(/^\p{M}+/u, "");
/**
 * Whether a hidden name or a secret value of `s` is searched for by a key that is one of Bardo's
 * words or one letter while it is written otherwise (`Iſ`, whose key is `is`), and `word` is that
 * key as written: main hid every `is` for it, the branch leaves the plain word (issue #68).
 */
const bareWord = (s: Setup, word: string) =>
  [...s.hidden, ...s.secrets].some((h) => {
    const k = keyOf(h);
    return (
      written(word) === k &&
      written(h) !== k &&
      (k.length < MIN_REDACTED || PROTOCOL_WORDS.has(k))
    );
  });
/**
 * The characters main replaced that the branch does not, but those of a span main replaced that
 * is a bare word (bareWord): the one place the branch hides less, on purpose.
 */
const pair = (text: string, main: string, now: string) => {
  const was = replaced(text, main);
  return [was, replaced(text, now, was ?? undefined)] as const;
};
const missing = (
  s: Setup,
  text: string,
  main: Set<number> | null,
  now: Set<number> | null,
) => {
  expect(main).not.toBeNull();
  expect(now).not.toBeNull();
  const t = text.normalize("NFC");
  const spanAt = (i: number) => {
    let a = i;
    let b = i + 1;
    while (main?.has(a - 1)) a--;
    while (main?.has(b)) b++;
    return t.slice(a, b);
  };
  // a space between two spans the branch replaced hides nothing: where main replaced a whole name,
  // the branch may replace its two words (main skipped them in a text with a control character and
  // read the name whole in a second pass; the branch reads it whole through the fold at once)
  const between = (i: number) =>
    /^\s$/u.test(t.charAt(i)) && now?.has(i - 1) && now?.has(i + 1);
  return [...(main ?? [])].filter(
    (i) => !now?.has(i) && !between(i) && !bareWord(s, spanAt(i)),
  );
};

// main's word edges (main68/lens.ts)
const BEFORE = "(?<![\\p{L}\\p{N}])(?<![\\p{L}\\p{N}]_+)(?<!\\p{N}[.,])";
const AFTER = "(?![\\p{L}\\p{N}])(?!_+[\\p{L}\\p{N}])(?![.,]\\p{N})";
const UNSPACED =
  "[\\p{Script=Hangul}\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}]";
/** What each letter of a key may be met as: the letters that look like two Latin ones. */
const EITHER: Readonly<Record<string, string>> = {
  n: "nνη",
  v: "vν",
  h: "hη",
  u: "uυ",
  y: "yυ",
  ν: "nvν",
  υ: "uyυ",
  η: "hnη",
};
/**
 * Whether a hidden name or a secret value of `s` occurs in `text` under the rule the branch
 * states, written apart from lens.ts: its key, in the fold, across seams, at main's word edges, or
 * (two characters or more) next to a letter of a script that writes no spaces, as the recap check
 * reads it; not where it is the bare word of bareWord, and not where it is written as a known or
 * learned name, with the marks and invisible characters after it, and as no hidden one.
 */
const occurs = (s: Setup, text: string) => {
  const blind = (t: string) =>
    caseless(stripControl(t).normalize("NFC")).replace(/^\p{M}+/u, "");
  const learned = learnedOf(s).map((i) => s.hidden[i] ?? "");
  const hidden = s.hidden.filter((h) => !learned.includes(h));
  const known = new Set(
    [...s.known, ...learned].flatMap((n) => [n, ...n.split(" ")].map(blind)),
  );
  const hiddenAs = new Set(hidden.map(blind));
  const trailing = /[\p{M}\p{Default_Ignorable_Code_Point}]*/uy;
  return [text, mainReadAs(text)].some((raw) => {
    const t = raw.normalize("NFC");
    const f = foldOf(t);
    // a secret value Bardo cannot search for (`to`) is hidden by its key alone
    const searched = s.secrets.filter((v) => secretFit(v) === "searchable");
    return [...hidden, ...searched].some((h) => {
      const k = keyOf(h);
      if (k === "") return false;
      const body = Array.from(k, (ch) =>
        EITHER[ch] ? `[${EITHER[ch]}]` : escapeRe(ch),
      ).join(`${SEAM}*`);
      const long = Array.from(k).length >= 2;
      const re = new RegExp(
        long
          ? `(?:${BEFORE}|(?<=${UNSPACED}))${body}(?:${AFTER}|(?=${UNSPACED}))`
          : `${BEFORE}${body}${AFTER}`,
        "gu",
      );
      return [...f.text.matchAll(re)].some((m) => {
        const end = m.index + m[0].length;
        const from = f.from === null ? m.index : (f.from[m.index] ?? 0);
        const to = f.to === null ? end : (f.to[end - 1] ?? from);
        const word = t.slice(from, to);
        if (bareWord(s, word)) return false;
        trailing.lastIndex = to;
        const as = blind(
          t.slice(from, to + (trailing.exec(t)?.[0].length ?? 0)),
        );
        return s.secrets.includes(h) || !known.has(as) || hiddenAs.has(as);
      });
    });
  });
};
const case_ = setup.chain((s) => fc.tuple(fc.constant(s), textFor(s)));

describe("never hides less than origin/main (differential properties)", () => {
  it(
    "player views: every character main replaced is replaced, in a reply and read back from a sight",
    () => {
      fc.assert(
        fc.property(case_, ([s, text]) => {
          const { main, now } = lenses(s);
          expect(
            missing(
              s,
              text,
              ...pair(text, main.redact(text), now.redact(text)),
            ),
          ).toEqual([]);
          expect(
            missing(
              s,
              text,
              ...pair(text, readBack(main, text), readBack(now, text)),
            ),
          ).toEqual([]);
        }),
        { numRuns: RUNS, ...SEED },
      );
    },
    TIME,
  );
  it(
    "a sight is written byte for byte as main writes it",
    () => {
      fc.assert(
        fc.property(case_, ([s, text]) => {
          const { main, now } = lenses(s);
          expect(now.tokenize(text)).toBe(main.tokenize(text));
          expect(now.tokenize(text.normalize("NFD"))).toBe(
            main.tokenize(text.normalize("NFD")),
          );
        }),
        { numRuns: RUNS, ...SEED },
      );
    },
    TIME,
  );
  it(
    "stored sights: one either side wrote, read back by either, hides what main's read back by main did",
    () => {
      fc.assert(
        fc.property(case_, ([s, text]) => {
          const { main, now } = lenses(s);
          const was = replaced(text, readBack(main, text));
          for (const [writer, reader, what] of [
            [main, now, "main's sight read now"],
            [now, now, "a sight written now"],
            [now, main, "a sight written now read by main"],
          ] as const)
            expect(
              missing(
                s,
                text,
                was,
                replaced(
                  text,
                  readBack(writer, text, reader),
                  was ?? undefined,
                ),
              ),
              what,
            ).toEqual([]);
        }),
        { numRuns: RUNS, ...SEED },
      );
    },
    TIME,
  );
  it(
    "the recap check: every recap main refused is refused",
    () => {
      fc.assert(
        fc.property(case_, ([s, text]) => {
          const { main, now } = lenses(s);
          const sources = { terms: s.secrets, prose: [], party: [] };
          const was = mainRecapChecker(sources, main)(text);
          // the one refusal not kept: main refused it as hidden, and no hidden name or secret
          // occurs in it (main refused any recap its lens only normalized: a Korean one, read as
          // jamo, came back composed)
          const exempt =
            was !== null &&
            was.words.length === 0 &&
            was.unmet.length === 0 &&
            !occurs(s, text);
          if (was !== null && !exempt)
            expect(recapChecker(sources, now)(text)).not.toBeNull();
        }),
        { numRuns: RUNS, ...SEED },
      );
    },
    TIME,
  );
  // Guards only: the branch reads GM only headings and lines and veils as main does, through the
  // same code, so these two cannot fail unless that code changes again.
  it(
    "GM only headings: every line main hid is hidden",
    () => {
      const heading = fc.constantFrom(
        "## GM only",
        "**GM only**",
        "### gm-only ###",
        "GM only\n-----",
        "# GM only notes",
      );
      const doc = fc
        .tuple(heading.chain(variant), edge, edge)
        .map(([h, a, b]) =>
          [
            "# Rook",
            "Public line.",
            `${a}${h}${b}`,
            "",
            "SECRET body.",
            "## Public",
            "Seen.",
          ].join("\n"),
        );
      fc.assert(
        fc.property(doc, (d) => {
          const main = mainGmOnlyLines(d);
          const now = gmOnlyLines(d);
          expect(main.map((g, i) => g && !now[i])).not.toContain(true);
        }),
        { numRuns: RUNS * 4, ...SEED },
      );
    },
    TIME,
  );
  it(
    "lines and veils: every hit main gave is given",
    () => {
      const LINES = [
        "vomit",
        "suicide",
        "יין",
        "خمر",
        "قتل",
        "spiders",
        "torture",
      ];
      fc.assert(
        fc.property(
          fc
            .constantFrom(...LINES)
            .chain((l) => fc.tuple(fc.constant(l), variant(l), edge, edge)),
          ([line, v, a, b]) => {
            const limits: Limit[] = [{ id: 1, kind: "line", text: line }];
            const texts = [
              { what: "A record", text: `They saw ${a}${v}${b} there.` },
            ];
            if (mainLineWarnings(limits, texts).length > 0)
              expect(lineWarnings(limits, texts).length).toBeGreaterThan(0);
          },
        ),
        { numRuns: RUNS, ...SEED },
      );
    },
    TIME,
  );
});
