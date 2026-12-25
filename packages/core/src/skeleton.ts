import { escapeRe, stripControl } from "./text.ts";

/**
 * What a reader may take a character of "gm only" for: the plain letter, then the characters that
 * look like it (code points, because the letters are invisible to review). A small table for the
 * letters of one marker, not the Unicode confusables list: a lookalike outside it is a residual.
 */
const LOOKALIKES: Readonly<Record<string, readonly number[]>> = {
  g: [0x261, 0x50d],
  m: [0x39c, 0x41c, 0x43c],
  o: [0x39f, 0x3bf, 0x41e, 0x43e, 0x585, 0x1d0f, 0x2c9e, 0x2c9f],
  n: [0x274, 0x578],
  l: [0x49, 0x196, 0x1c0, 0x4c0, 0x4cf],
  y: [0x28f, 0x3a5, 0x3b3, 0x443, 0x4ae, 0x4af],
};

const FOLD = new Map<string, string>(
  Object.entries(LOOKALIKES).flatMap(([letter, codes]) =>
    codes.map((code) => [String.fromCharCode(code), letter] as const),
  ),
);

/** Characters a renderer draws as nothing, or draws on the letter before them. */
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{M}]/gu;

/** `text` with each lookalike of a letter of "gm only" read as that letter. */
export const foldLookalikes = (text: string): string => {
  let out = "";
  for (const ch of text) out += FOLD.get(ch) ?? ch;
  return out;
};

/**
 * `text` as a viewer who cannot tell the unseen from the absent reads it: compatibility forms
 * folded, control, format, default-ignorable and combining characters dropped, lookalikes of the
 * letters of "gm only" read as those letters. Only ever used to widen what is hidden.
 */
export const skeleton = (text: string): string =>
  foldLatin(
    foldLookalikes(
      stripControl(lunate(text).normalize("NFKD")).replace(UNSEEN, ""),
    ),
  );

/** The lunate sigmas (ϲ, Ϲ) look like c, and NFKD would make them ς and Σ first. */
const lunate = (text: string) => text.replace(/[ϲϹ]/g, "c");

/**
 * Latin letters' look-alikes from other scripts (Cyrillic, Greek) that the leak check reads as
 * the letter they look like, besides those skeleton folds: the recap check and the lines check
 * read text through both (readAs). Only ever used to widen what counts.
 */
const SCRIPT_LOOKALIKES: Readonly<Record<string, string>> = {
  "\u0430": "a", // cyrillic small letter a
  "\u0432": "b", // cyrillic small letter ve
  "\u0435": "e", // cyrillic small letter ie
  "\u0451": "e", // cyrillic small letter io
  "\u043a": "k", // cyrillic small letter ka
  "\u043c": "m", // cyrillic small letter em
  "\u043d": "h", // cyrillic small letter en
  "\u043e": "o", // cyrillic small letter o
  "\u0440": "p", // cyrillic small letter er
  "\u0441": "c", // cyrillic small letter es
  "\u0442": "t", // cyrillic small letter te
  "\u0443": "y", // cyrillic small letter u
  "\u0445": "x", // cyrillic small letter ha
  "\u0456": "i", // cyrillic small letter byelorussian-ukrainian i
  "\u0457": "i", // cyrillic small letter yi
  "\u0458": "j", // cyrillic small letter je
  "\u0455": "s", // cyrillic small letter dze
  "\u0501": "d", // cyrillic small letter komi de
  "\u04cf": "l", // cyrillic small letter palochka
  "\u0261": "g", // latin small letter script g
  "\u03bf": "o", // greek small letter omicron
  "\u03b1": "a", // greek small letter alpha
  "\u03b5": "e", // greek small letter epsilon
  "\u03b9": "i", // greek small letter iota
  "\u03ba": "k", // greek small letter kappa
  "\u03bd": "v", // greek small letter nu
  "\u03c1": "p", // greek small letter rho
  "\u03c4": "t", // greek small letter tau
  "\u03c5": "u", // greek small letter upsilon
  "\u03c7": "x", // greek small letter chi
};
const foldScripts = (text: string) => {
  let out = "";
  for (const ch of text) {
    const low = ch.toLowerCase();
    const f = SCRIPT_LOOKALIKES[low];
    out += f === undefined ? ch : ch === low ? f : f.toUpperCase();
  }
  return out;
};
/** `text` as a reader who cannot tell look-alike letters apart reads it. */
export const readAs = (text: string) => foldScripts(skeleton(text));

/**
 * `text` blind to case: every letter a case-blind regular expression takes for another reads as
 * the same (`ᲀ`, an old form of `в`, as `в`), and a few more (`ß` as `ss`, dotless `ı` as `i`).
 */
export const caseless = (text: string) =>
  text.toLowerCase().toUpperCase().toLowerCase();

/**
 * Capitals of Greek and Cyrillic that look like a Latin capital and neither list above reads, by
 * their lower-case form (the fold is blind to case): Β, Ζ, Ϲ, Ϳ, Ԛ, Ԝ and Һ.
 */
const MORE_LOOKALIKES: Readonly<Record<string, string>> = {
  "\u03b2": "b", // greek small letter beta, for Β
  "\u03b6": "z", // greek small letter zeta, for Ζ
  "\u03f2": "c", // greek lunate sigma symbol, for Ϲ
  "\u03f3": "j", // greek letter yot, for Ϳ
  "\u051b": "q", // cyrillic small letter qa, for Ԛ
  "\u051d": "w", // cyrillic small letter we, for Ԝ
  "\u04bb": "h", // cyrillic small letter shha, for Һ
};

/**
 * Letters the fold keeps as they are, because they look like more than one Latin letter, a
 * capital like one and the small letter like another (Ν like N, ν like v): a key matches either
 * (foldSource): Ν and Υ, which the lists read one way each, and Η, whose small letter looks like n.
 */
const TWO_WAY: Readonly<Record<string, string>> = {
  "\u03bd": "nv", // greek small letter nu: Ν, ν
  "\u03c5": "uy", // greek small letter upsilon: Υ, υ
  "\u03b7": "hn", // greek small letter eta: Η, η
};

/**
 * How the fold reads a look-alike, by its lower-case form: as the lists above read it, the
 * capital's reading first (a Greek capital Μ is read as M, so μ is too), so the fold stays blind to
 * case. Derived from the lists, so they stay the tables; Latin's own I, which the marker list
 * reads as l, is left out: the fold would read every i as l.
 */
const FOLD_LOOKALIKES: ReadonlyMap<string, string> = (() => {
  const exact = new Map(FOLD);
  const out = new Map<string, string>();
  for (const ch of [
    ...exact.keys(),
    ...Object.keys(SCRIPT_LOOKALIKES),
    ...Object.keys(MORE_LOOKALIKES),
  ]) {
    const low = caseless(ch);
    if (low.charCodeAt(0) < 0x80 || TWO_WAY[low] !== undefined) continue;
    const read =
      exact.get(low.toUpperCase()) ??
      SCRIPT_LOOKALIKES[low] ??
      MORE_LOOKALIKES[low] ??
      exact.get(low);
    if (read !== undefined) out.set(low, read.toLowerCase());
  }
  return out;
})();

/**
 * What reads as an apostrophe: ‘ ’ ‛ ′ and the modifier letters drawn like one (ʹ ʻ ʼ ʽ ʾ ʿ ˈ ˊ ˋ ˮ ߴ ꞌ), which
 * would else join a name to the letters after it (`Maraʼs`).
 */
const APOSTROPHES =
  /[\u{2018}\u{2019}\u{201B}\u{2032}\u{2B9}\u{2BB}-\u{2BF}\u{2C8}\u{2CA}\u{2CB}\u{2EE}\u{7F4}\u{A78C}]/gu;

/**
 * Latin letters that NFKD does not take apart, by the plain ASCII a reader writes for them
 * (`Bjorn` for `Bjørn`, `Lodz` for `Łódź`). Lower case: the fold is blind to case, and `ß`, `ı` and
 * `œ` read so already through `caseless` or this table. Applied to the hidden name and to the
 * text alike, as the lookalike lists are.
 */
export const LATIN_ASCII: Readonly<Record<string, string>> = {
  "\u00e6": "ae", // æ
  "\u00f8": "o", // ø
  "\u00fe": "th", // þ
  "\u00f0": "d", // ð
  "\u0111": "d", // đ
  "\u0127": "h", // ħ
  "\u0142": "l", // ł
  "\u0153": "oe", // œ
  "\u00df": "ss", // ß
  "\u0131": "i", // ı
  "\u014b": "n", // ŋ
  "\u0167": "t", // ŧ
  "\u0138": "q", // ĸ
};

/** `text` with each letter of LATIN_ASCII written as its plain ASCII spelling, in the letter's case. */
export const foldLatin = (text: string): string => {
  let out = "";
  for (const ch of text.replace(APOSTROPHES, "'")) {
    const low = ch.toLowerCase();
    const plain = LATIN_ASCII[low];
    out +=
      plain === undefined
        ? ch
        : ch === low
          ? plain
          : `${plain.slice(0, 1).toUpperCase()}${plain.slice(1)}`;
  }
  return out;
};

/** What one code unit of a key matches: itself, and a two-way letter that may read as it. */
const MATCHES: ReadonlyMap<string, string> = (() => {
  const out = new Map<string, string>();
  for (const [ch, reads] of Object.entries(TWO_WAY)) {
    out.set(ch, ch + reads);
    for (const r of reads) out.set(r, (out.get(r) ?? r) + ch);
  }
  return out;
})();

/** Dropped by the fold: control, format, separator and default-ignorable characters, but letters. */
const DROPPED =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|(?![\p{L}\p{N}])\p{Default_Ignorable_Code_Point}/u;
const MARK = /\p{M}/u;
const IOTA_BELOW = "\u0345";
const LEADING_MARKS = /^\p{M}+/u;
const GLUES = /[\p{L}\p{N}\p{M}_.,]/u;
/** Hangul syllables: no accent to drop, and nothing to read otherwise. */
const HANGUL = /^[\uac00-\ud7a3]$/;
const LETTER = /[\p{L}\p{N}]/u;
/**
 * Scripts whose combining marks are accents or vowel points a reader may add or leave out: on
 * other scripts (Devanagari, Thai, kana) a mark spells, and the fold keeps it.
 */
const ACCENTED =
  /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Armenian}\p{Script=Coptic}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Common}\p{Script=Inherited}]/u;
/**
 * What the fold puts where it dropped or rewrote a character that is no letter or digit (a
 * zero-width space, a control, `™`): a word ends there for a whole-word match, as it did where
 * that character stood, and a name matches across it (`I<ZWSP>de` is `Ide`). Never in a key.
 */
export const SEAM = "\u0000";

/** How one code point reads (its NFKD form): in its own letters and case, and folded. */
interface Reading {
  readonly kind: "letter" | "mark" | "other";
  readonly seen: string;
  readonly folded: string;
  /** Whether a mark after it is an accent; null: it has no base, and leaves that as it was. */
  readonly accented: boolean | null;
  /** Whether it reads as itself. */
  readonly same: boolean;
  /**
   * `seen` and `folded` but for the marks they start with (`ำ` is a nikhahit, then a letter): after
   * a letter whose accents are read through, as a mark written there reads.
   */
  readonly seenOn: string;
  readonly foldedOn: string;
  /**
   * Whether, read so, it could join the words around it into one, or end one where it did not
   * (it reads as nothing, or as a letter, digit or `_`, `.`, `,`): a SEAM goes around it.
   */
  readonly glues: boolean;
  /** Whether it reads as itself in both readings, alone and after any letter: no mark. */
  readonly plain: boolean;
}
const readingOf = (cp: string): Reading => {
  if (HANGUL.test(cp))
    return {
      kind: "letter",
      seen: cp,
      folded: cp,
      accented: false,
      same: true,
      seenOn: cp,
      foldedOn: cp,
      glues: true,
      plain: true,
    };
  let seen = "";
  // ...and what is folded: as seen (the iota subscript, an iota in another case, kept: `ᾳ`, `ΑΙ`)
  let kept = "";
  let accented: boolean | null = null;
  // a mark of the same code point after its base: as that base decides
  let base: boolean | null = null;
  for (const ch of lunate(cp).normalize("NFKD")) {
    if (DROPPED.test(ch)) continue;
    if (MARK.test(ch)) {
      if (base !== true || ch === IOTA_BELOW) {
        seen += ch;
        kept += ch;
      }
      continue;
    }
    base = ACCENTED.test(ch);
    if (accented === null) accented = base;
    seen += ch;
    kept += ch;
  }
  // in another case a letter may decompose anew (`İ` is `i` and a dot above)
  let folded = "";
  base = null;
  for (const ch of caseless(kept).normalize("NFKD")) {
    if (MARK.test(ch)) {
      if (base !== true) folded += ch;
      continue;
    }
    base = ACCENTED.test(ch);
    folded +=
      LATIN_ASCII[ch] ??
      FOLD_LOOKALIKES.get(ch) ??
      ch.replace(APOSTROPHES, "'");
  }
  // composed again, as the text it is met in is (Hangul jamo, `㈒` read as `(마)`)
  seen = seen.normalize("NFC");
  folded = folded.normalize("NFC");
  return {
    kind: LETTER.test(cp) ? "letter" : MARK.test(cp) ? "mark" : "other",
    seen,
    folded,
    accented,
    same: folded === cp,
    seenOn: seen.replace(LEADING_MARKS, ""),
    foldedOn: folded.replace(LEADING_MARKS, ""),
    glues: folded === "" || GLUES.test(folded),
    plain: folded === cp && seen === cp && !MARK.test(cp),
  };
};
// the readings met so far: in the Basic Multilingual Plane, by where each is in `met` (plus one;
// 0 for none yet), the rest by a map
const met: Reading[] = [];
const bmp = new Int32Array(0x10000);
const READINGS_KEPT = 4096;
const astral = new Map<number, Reading>();
const readingAt = (code: number): Reading => {
  if (code <= 0xffff) {
    const at = bmp[code] ?? 0;
    if (at !== 0) return met[at - 1] as Reading;
    const r = readingOf(String.fromCharCode(code));
    met.push(r);
    bmp[code] = met.length;
    return r;
  }
  const known = astral.get(code);
  if (known !== undefined) return known;
  const r = readingOf(String.fromCodePoint(code));
  if (astral.size >= READINGS_KEPT) astral.clear();
  astral.set(code, r);
  return r;
};

/** A text's fold, with where in the text each of its code units comes from. */
export interface Folded {
  readonly text: string;
  /**
   * For each code unit of `text`: the start and the end, in the text, of what it was read from.
   * Null when each code unit comes from the one at the same place (printable ASCII).
   */
  readonly from: ArrayLike<number> | null;
  readonly to: ArrayLike<number> | null;
}

/** Printable ASCII, tab and newline: each reads as itself, lower-cased. */
const PLAIN = /^[\t\n\x20-\x7e]*$/;

const walk = (text: string, cased: boolean, seams: boolean): Folded => {
  if (PLAIN.test(text))
    return { text: cased ? text : text.toLowerCase(), from: null, to: null };
  let out = "";
  let from = new Int32Array(text.length + 16);
  let to = new Int32Array(from.length);
  let n = 0;
  const room = (k: number) => {
    if (n + k <= from.length) return;
    const f = new Int32Array((n + k) * 2);
    const t = new Int32Array(f.length);
    f.set(from);
    t.set(to);
    from = f;
    to = t;
  };
  // every code unit of a code point's reading comes from the whole code point
  const put = (s: string, i: number, end: number) => {
    out += s;
    room(s.length);
    for (let k = 0; k < s.length; k++, n++) {
      from[n] = i;
      to[n] = end;
    }
  };
  // a run of code units that read as themselves (but for the case of ASCII letters, lowered at
  // the end), copied whole
  let run = 0;
  const flush = (at: number) => {
    if (run === at) return;
    out += text.slice(run, at);
    room(at - run);
    for (let k = run; k < at; k++, n++) {
      from[n] = k;
      to[n] = k + 1;
    }
  };
  // whether a combining mark here sits on a base whose accents are read through: one with no
  // base is kept, as a reading of it alone keeps it
  let accented = false;
  let i = 0;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c < 0x80) {
      if (c >= 0x20 ? c !== 0x7f : c === 0x09 || c === 0x0a) accented = true;
      else {
        flush(i);
        if (seams) put(SEAM, i, i + 1);
        run = i + 1;
      }
      i++;
      continue;
    }
    const code = text.codePointAt(i) ?? c;
    const end = i + (code > 0xffff ? 2 : 1);
    const r = readingAt(code);
    if (r.plain && end === i + 1) {
      if (r.accented !== null) accented = r.accented;
      i = end;
      continue;
    }
    flush(i);
    run = end;
    if (r.kind === "mark") {
      // the iota subscript is an iota in another case
      if (r.folded !== r.seen) put(cased ? r.seen : r.folded, i, end);
      else if (accented) {
        // an accent read through belongs to its letter: a match that ends there takes it along
        if (n > 0) to[n - 1] = end;
        if (seams) put(SEAM, i, end);
      } else if (r.seen !== "") put(r.seen, i, end);
      else if (seams) put(SEAM, i, end);
    } else if (r.kind === "letter" || r.same) {
      if (accented) put(cased ? r.seenOn : r.foldedOn, i, end);
      else put(cased ? r.seen : r.folded, i, end);
      if (r.accented !== null) accented = r.accented;
    } else {
      const seam = seams && r.glues;
      if (seam) put(SEAM, i, end);
      if (r.folded !== "") {
        put(cased ? r.seen : r.folded, i, end);
        if (seam) put(SEAM, i, end);
      }
      if (r.accented !== null) accented = r.accented;
    }
    i = end;
  }
  flush(text.length);
  return {
    text: cased ? out : out.toLowerCase(),
    from: from.subarray(0, n),
    to: to.subarray(0, n),
  };
};

/**
 * `text` as a reader who cannot tell variants apart reads it, the form player views compare hidden
 * names and secret values in: compatibility forms read as their plain twins (NFKD: a full-width
 * `Ｉ`, `™` as `tm`), case folded, control, format and default-ignorable characters dropped (a
 * zero-width space, a variation selector), accents and vowel points dropped on Latin, Greek,
 * Cyrillic, Armenian, Coptic, Arabic, Hebrew and Syriac letters (on other scripts a mark spells,
 * and stays), and the look-alikes of the lists above read as the Latin letter they imitate. Only
 * ever used to widen what is hidden.
 */
export const fold = (text: string): string =>
  walk(text.normalize("NFC"), false, false).text;

/**
 * fold(text) with a SEAM where a character that is no letter or digit was dropped or rewritten,
 * and where each code unit comes from in `text` (NFC): what a whole-word match runs on.
 */
export const foldOf = (text: string): Folded => walk(text, false, true);

/**
 * A regular expression source that matches `key` (a fold) in a fold, or across seams in a foldOf
 * text (`seams`): each two-way letter as itself or what it may read as, and, where the text holds
 * a two-way letter (`twoWay`, TWO_WAY_IN), each Latin letter as itself or one that may read as it.
 */
export const foldSource = (
  key: string,
  seams: boolean,
  twoWay: boolean,
): string =>
  Array.from(key, (ch) => {
    const m = twoWay || TWO_WAY[ch] !== undefined ? MATCHES.get(ch) : undefined;
    return m === undefined ? escapeRe(ch) : `[${m}]`;
  }).join(seams ? `${SEAM}*` : "");

/** Whether a fold holds a two-way letter. */
export const TWO_WAY_IN = new RegExp(`[${Object.keys(TWO_WAY).join("")}]`);

/** The letters of a key that a letter of a fold may be read as (foldSource): itself, and each key letter that matches it. */
export const readBy = (ch: string): readonly string[] =>
  READ_BY.get(ch) ?? [ch];
const READ_BY: ReadonlyMap<string, readonly string[]> = (() => {
  const out = new Map<string, string[]>();
  for (const [key, reads] of MATCHES)
    for (const r of reads) out.set(r, [...(out.get(r) ?? [r]), key]);
  return new Map([...out].map(([r, ks]) => [r, [...new Set(ks)]]));
})();

/**
 * `text` read as fold reads it, but in its own letters and case: compatibility forms read as their
 * plain twins, what renders as nothing and accents dropped. What tells whether a variant of a
 * name is written with a capital.
 */
export const seenForm = (text: string): string => walk(text, true, false).text;
