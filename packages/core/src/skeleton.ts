/**
 * Letters of other scripts, and Latin's own small capitals and clicks, that a reader takes for a
 * basic Latin letter, by their lower-case form. Both cases of a pair read as one letter, the one
 * the capital looks like (Greek nu as n), so the skeleton stays blind to case. A short table
 * picked from Unicode's confusables (UTS #39) for the letters names and the "gm only" marker are
 * written in, not the whole list: a look-alike outside it is a residual (SECURITY.md). Keys are
 * escapes: the letters are invisible to review.
 */
const LOOKALIKE: Readonly<Record<string, string>> = {
  // Cyrillic
  "\u0430": "a", // cyrillic small letter a
  "\u0432": "b", // cyrillic small letter ve
  "\u0441": "c", // cyrillic small letter es
  "\u0501": "d", // cyrillic small letter komi de
  "\u0435": "e", // cyrillic small letter ie
  "\u050d": "g", // cyrillic small letter komi sje
  "\u043d": "h", // cyrillic small letter en
  "\u0456": "i", // cyrillic small letter byelorussian-ukrainian i
  "\u0458": "j", // cyrillic small letter je
  "\u043a": "k", // cyrillic small letter ka
  "\u04cf": "l", // cyrillic small letter palochka
  "\u043c": "m", // cyrillic small letter em
  "\u043e": "o", // cyrillic small letter o
  "\u0440": "p", // cyrillic small letter er
  "\u051b": "q", // cyrillic small letter qa
  "\u0455": "s", // cyrillic small letter dze
  "\u0442": "t", // cyrillic small letter te
  "\u051d": "w", // cyrillic small letter we
  "\u0445": "x", // cyrillic small letter ha
  "\u0443": "y", // cyrillic small letter u
  "\u04af": "y", // cyrillic small letter straight u
  // Greek
  "\u03b1": "a", // greek small letter alpha
  "\u03b2": "b", // greek small letter beta
  "\u03b5": "e", // greek small letter epsilon
  "\u03b6": "z", // greek small letter zeta
  "\u03b7": "h", // greek small letter eta
  "\u03b9": "i", // greek small letter iota
  "\u03ba": "k", // greek small letter kappa
  "\u03bc": "m", // greek small letter mu
  "\u03bd": "n", // greek small letter nu
  "\u03bf": "o", // greek small letter omicron
  "\u03c1": "p", // greek small letter rho
  "\u03c4": "t", // greek small letter tau
  "\u03c5": "y", // greek small letter upsilon
  "\u03b3": "y", // greek small letter gamma
  "\u03c7": "x", // greek small letter chi
  // Armenian, Coptic
  "\u0578": "n", // armenian small letter vo
  "\u0585": "o", // armenian small letter oh
  "\u057d": "u", // armenian small letter seh
  "\u2c9f": "o", // coptic small letter o
  // Latin small capitals, script g, iota and the dental click
  "\u0261": "g", // latin small letter script g
  "\u0269": "l", // latin small letter iota
  "\u01c0": "l", // latin letter dental click
  "\u0274": "n", // latin letter small capital n
  "\u1d0f": "o", // latin letter small capital o
  "\u028f": "y", // latin letter small capital y
  // case folding, not a look-alike: final sigma is sigma
  "\u03c2": "\u03c3", // greek small letter final sigma
};

/** What a renderer draws as nothing: control, format and default-ignorable characters. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
const MARK = /\p{M}/u;
/** Bases whose combining marks are accents to read through: on other scripts a mark spells. */
const ACCENTED =
  /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]/u;

/** How one code point reads (its NFKD form): in its own letters and case, and as skeleton reads it. */
interface Reading {
  /** Whether it is a combining mark, which the base before it reads through or keeps. */
  readonly mark: boolean;
  readonly seen: string;
  readonly folded: string;
  /** Whether a mark after it is an accent to read through. */
  readonly accented: boolean;
}
const readingOf = (cp: string): Reading => {
  let seen = "";
  let folded = "";
  let accented: boolean | null = null;
  for (const ch of cp.normalize("NFKD")) {
    if (UNSEEN.test(ch)) continue;
    if (MARK.test(ch)) {
      // a mark after a base of the same code point: as that base decides
      if (accented !== true) {
        seen += ch;
        folded += ch;
      }
      continue;
    }
    if (accented === null) accented = ACCENTED.test(ch);
    seen += ch;
    const low = ch.toLowerCase();
    folded += LOOKALIKE[low] ?? low;
  }
  return accented === null
    ? { mark: seen !== "", seen, folded, accented: true }
    : { mark: false, seen, folded, accented };
};
const READINGS_KEPT = 4096;
const readings = new Map<number, Reading>();
const readingAt = (code: number): Reading => {
  const known = readings.get(code);
  if (known !== undefined) return known;
  const r = readingOf(String.fromCodePoint(code));
  if (readings.size >= READINGS_KEPT) readings.clear();
  readings.set(code, r);
  return r;
};

/** A text's skeleton, with where in the text each of its code units comes from. */
export interface Skeleton {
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

const walk = (text: string, cased: boolean): Skeleton => {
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
  // the run of printable ASCII not yet written out, from `run` to `i`
  let run = 0;
  const flush = (i: number) => {
    if (run < i)
      out += cased ? text.slice(run, i) : text.slice(run, i).toLowerCase();
  };
  // whether a combining mark here sits on a base whose accents are read through
  let accented = true;
  let i = 0;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c < 0x80) {
      if (c >= 0x20 ? c !== 0x7f : c === 0x09 || c === 0x0a) {
        accented = true;
        room(1);
        from[n] = i;
        to[n] = i + 1;
        n++;
      } else {
        // another ASCII control: dropped
        flush(i);
        run = i + 1;
      }
      i++;
      continue;
    }
    flush(i);
    const code = text.codePointAt(i) ?? c;
    const end = i + (code > 0xffff ? 2 : 1);
    const r = readingAt(code);
    if (r.mark && accented) {
      // an accent read through belongs to its letter: a match that ends there takes it along
      if (n > 0) to[n - 1] = end;
    } else if (r.seen !== "") {
      if (!r.mark) accented = r.accented;
      // every code unit of a code point's reading comes from the whole code point
      const s = cased ? r.seen : r.folded;
      out += s;
      room(s.length);
      for (let k = 0; k < s.length; k++, n++) {
        from[n] = i;
        to[n] = end;
      }
    }
    i = end;
    run = i;
  }
  flush(i);
  return { text: out, from: from.subarray(0, n), to: to.subarray(0, n) };
};

/**
 * `text` as a reader who cannot tell variants apart reads it, the one form player views and the
 * recap check compare hidden names and secret values in: compatibility forms read as their plain
 * twins (NFKD: a full-width `Ｉ`, a ligature), case folded, what renders as nothing dropped
 * (control, format and default-ignorable characters: a zero-width space, a variation selector),
 * accents dropped (a combining mark on a Latin, Greek or Cyrillic letter, or on no letter; on
 * another script it spells, and stays), and the look-alikes of LOOKALIKE read as the Latin letter
 * they imitate. Only ever used to widen what is hidden, never to show anything.
 */
export const skeleton = (text: string): string => walk(text, false).text;

/** skeleton(text) with where each of its code units comes from in `text`. */
export const skeletonOf = (text: string): Skeleton => walk(text, false);

/**
 * `text` as skeleton reads it, but in its own letters and case: compatibility forms read as their
 * plain twins, what renders as nothing and accents dropped. What tells whether a variant of a
 * name is written with a capital.
 */
export const seenForm = (text: string): string => walk(text, true).text;
