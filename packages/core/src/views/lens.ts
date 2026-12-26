import type { CampaignConfig } from "../campaign/config.ts";
import { slugify, slugifyUnspelled } from "../campaign/path.ts";
import type { EntityHeader, Scalar } from "../entity/entityFile.ts";
import { groupAt, isRecord, isStringArray } from "../guards.ts";
import { MADE_TAIL } from "../hash.ts";
import {
  type Claim,
  knowsName,
  knowsSecret,
  nameStamp,
} from "../knowledge/knowledge.ts";
import { CORE, MODULES } from "../modules/modules.ts";
import {
  caseless,
  type Folded,
  fold,
  foldOf,
  foldSource,
  readBy,
  SEAM,
  seenForm,
  TWO_WAY_IN,
} from "../skeleton.ts";
import { escapeRe, stripControl } from "../text.ts";
import { wayKnowledge } from "../world/ways.ts";
import type { Entity } from "../world.ts";
import { type MainMatching, mainMatching } from "./mainMatching.ts";

export type ViewSpec =
  | { readonly kind: "gm" }
  | { readonly kind: "party" }
  | {
      readonly kind: "character";
      readonly id: string;
      readonly gm?: boolean;
    };

/** What output calls the view: "gm" for --gm, with or without --as. */
export const viewLabel = (spec: ViewSpec): ViewSpec["kind"] =>
  spec.kind === "character" && spec.gm ? "gm" : spec.kind;

/** Whether the view was there to see a change: the GM's always, a player view when one of its viewers is in `present`. */
export const witnessed = (lens: Lens, present: readonly string[]) =>
  lens.kind === "gm" || present.some((p) => lens.viewers.includes(p));

export interface Lens {
  readonly kind: ViewSpec["kind"];
  readonly view: ViewSpec["kind"];
  readonly viewers: readonly string[];
  /** The party's characters, whoever the view is: what tells an event about the party from one about others. */
  readonly party: readonly string[];
  /** Whether the view may show this entity's real name (and id). */
  readonly knows: (entityId: string) => boolean;
  /**
   * How the view names an entity: its id and name when the name is known, else only its
   * shown_as. `header` stands in for an entity that is gone (an undone add).
   */
  readonly display: (
    entityId: string,
    header?: Pick<EntityHeader, "name" | "shownAs">,
  ) => Shown;
  /**
   * Redacts unlearned names and secret values (the identity for the GM). A secret number is never
   * searched for (issue #67): only its secret field is hidden. See RedactOptions for Bardo's own
   * text.
   */
  readonly redact: (text: string, opts?: RedactOptions) => string;
  /**
   * `redact` by the matching before #68 alone (a name or a secret value as written, in any case):
   * what `redact` runs first, and what the recap check also refuses a recap for.
   */
  readonly mainRedact: (text: string, opts?: RedactOptions) => string;
  /**
   * One fact value: text redacted. A number or a boolean is never hidden by its value (issue #67):
   * a secret one is hidden by its key (`hides`).
   */
  readonly redactValue: (value: Scalar) => Scalar;
  /**
   * Whether the view must hide an entity's fact or counter `key` whatever its value: the key
   * is also under the entity's `secret:` (a secret counter, as the scene sheet hides it).
   */
  readonly hides: (entityId: string, key: string) => boolean;
  /**
   * Where `redact(text, { fixedWords: true })` may leave a hidden name alone because it is one
   * of Bardo's words: [start, end) of each such word in `text` (NFC). The boundary redacts it
   * after all when it overlaps campaign text. [] for the GM.
   */
  readonly fixedWordHits: (
    text: string,
  ) => readonly (readonly [number, number])[];
  /**
   * Text with every name the view has not learned written as its entity's name token
   * (sight/sight.ts nameToken), and nothing else changed: what a sight holds, so a name learned
   * later renames it when it is read. Written as the matching before #68 wrote it
   * (mainMatching.ts): a variant spelling of a hidden name stays as written, like a secret value,
   * and `redact` hides it when the sight is read back. A name two hidden entities share reads as
   * `redact` reads it. The identity for the GM.
   */
  readonly tokenize: (text: string) => string;
  /**
   * How a name tokenize wrote as a token reads now (sight/sight.ts nameToken): the name itself
   * once the view learns it, its entity's shown-as until then, as the entity was when the name was
   * written, whatever has since taken its id; `[hidden]` when nothing tells what it was. A name
   * written as an ordinary word (`asWord`) reads `[hidden]`, never as its shown-as (issue #66).
   */
  readonly textName: (id: string, stamp: string, asWord?: boolean) => string;
  /**
   * A --gm view's: what the party's own lens names an entity by while no party character has
   * learned its name (its shown-as), what the GM calls it when the party meets it (issue #52);
   * undefined once the party knows the name, for an entity with no shown-as, where this view
   * names it so already (a --gm --as view that does not know the name), and in every player view.
   * withShownAs writes it.
   */
  readonly partyName: (
    entityId: string,
    header?: Pick<EntityHeader, "name" | "shownAs">,
  ) => string | undefined;
}

/**
 * A name in a --gm view: what the party calls it first, the real name after it, marked as the GM's
 * (Lens.partyName). A small model copies the first words it reads, so those are the safe ones.
 */
export const withShownAs = (name: string, shownAs: string | undefined) =>
  shownAs === undefined ? name : `${shownAs} (GM only, real name: ${name})`;

/** Lens.partyName as a --gm view's data field beside the name: `{ shownAs }`, or {} for none. */
export const shownAsOf = (lens: Lens, id: string) => {
  const shownAs = lens.partyName(id);
  return shownAs === undefined ? {} : { shownAs };
};

/** How `Lens.redact` treats a text that is not campaign prose. */
export interface RedactOptions {
  /**
   * The text is Bardo's own bookkeeping (an event or roll id, a timestamp, clock text), or text
   * Bardo rendered from data whose campaign fields were already redacted: a secret number inside
   * an id, a date or a time (r-12, 2026-11-12, 00:12) is not hidden there.
   */
  readonly bookkeeping?: boolean;
  /**
   * The text was rendered from data whose campaign fields were already redacted: a hidden name
   * that is one of Bardo's own words (PROTOCOL_WORDS, such as "End" or "Party") is left alone,
   * since what is left of it is Bardo's fixed text.
   */
  readonly fixedWords?: boolean;
  /**
   * The text is a recap the recap check reads: a hidden name or a secret value of two characters
   * or more counts next to a letter of a script that writes no spaces as well (UNSPACED_CLASS), so
   * a name a Korean particle follows (`김민준을`) is refused. Player views keep word edges there.
   */
  readonly unspaced?: boolean;
}

/** An entity as a view names it: the id only when the name is known (review r3 F5). */
export interface Shown {
  readonly id?: string;
  readonly name: string;
}

export { stripControl } from "../text.ts";

export const HIDDEN = "[hidden]";
/** What a player view shows in place of a value it hides. */
export type Hidden = typeof HIDDEN;
export const MIN_REDACTED = 2;

/**
 * Words Bardo's own output is made of: the keys and fixed values of its JSON, the words of its
 * fixed text, booleans, and the placeholders a player view shows. A secret value that is one of
 * them cannot be searched for without breaking the output or asserting something false, so it is
 * not searched for at all: check reports SECRET_NOT_HIDEABLE, and the player views hide the field
 * by its key (a secret: field is never shown; a fact or counter under the same key is a secret
 * stat). The core and each module list the words of their own output (ModuleSpec.words);
 * leaks-all.test.ts checks that every JSON key Bardo prints is here.
 */
export const PROTOCOL_WORDS: ReadonlySet<string> = new Set(
  [
    "true false null undefined yes no none nothing hidden someone somewhere unset",
    "a an the and or of to in on at by for is it as be if not no with from",
    "ok command revision data warnings warning error errors code message hint path report",
    ...[CORE, ...MODULES].flatMap((m) => m.words),
  ]
    .join(" ")
    .split(/\s+/)
    .filter(Boolean),
);

/** How a secret value can be hidden in a player view. */
export type SecretFit = "searchable" | "short" | "unsearchable" | "empty";

const normalSecret = (value: Scalar) =>
  stripControl(String(value)).trim().normalize("NFC");

/** Whether a secret value reads as a number: never searched for, whatever its length (issue #67). */
export const numericSecret = (value: Scalar) =>
  typeof value === "number" || NUMERIC.test(normalSecret(value));

export function secretFit(value: Scalar): SecretFit {
  if (typeof value === "boolean") return "unsearchable";
  const s = normalSecret(value);
  if (s === "") return "empty";
  // before the length: a one-digit secret stat is hidden by its key, never refused (PR #80 review)
  if (numericSecret(value)) return "unsearchable";
  if (s.length < MIN_REDACTED) return "short";
  if (!/[\p{L}\p{N}]/u.test(s) || PROTOCOL_WORDS.has(s.toLowerCase()))
    return "unsearchable";
  return "searchable";
}

/** The text a secret value is searched for by; null when it cannot be (see secretFit). */
export function secretToken(value: Scalar): string | null {
  return secretFit(value) === "searchable" ? normalSecret(value) : null;
}

/**
 * A name or value as written, blind to case and to the control characters output strips: what
 * learning a name or a secret compares, and what a written form of a name is.
 */
const written = (s: string) => stripControl(s).normalize("NFC").toLowerCase();
/**
 * What player views search for a name or a secret value by: its fold (skeleton.ts), without the
 * marks it begins with (a match takes them along, `Marks`), so a variant a reader cannot tell
 * from it is found too (issue #68).
 */
const key = (s: string) => {
  const f = fold(s).replace(LEADING_MARKS, "");
  // a name of nothing but marks has no key once they are left out: it is searched for as written,
  // as the matching before #68 did (Words.legacy)
  return f === "" ? written(s) : f;
};
/**
 * A name as written, blind to case as a case-blind regular expression is (`ς` is `σ`), but for
 * the marks it begins with, which a match leaves out.
 */
const blind = (s: string) =>
  caseless(stripControl(s).normalize("NFC")).replace(LEADING_MARKS, "");
// a mark a name begins with is on the character before it, which a reader may not see as its own
const LEADING_MARKS = /^\p{M}+/u;
const ONLY_MARKS = /^\p{M}+$/u;
const LETTER_IN = /[\p{L}\p{N}]/u;
/** A key of nothing but marks and invisible characters: no fold reads it. */
const LEGACY_KEY = /^[\p{M}\p{Default_Ignorable_Code_Point}]+$/u;
// `_` joins a word to the next (max_hp, pip_max): a name inside such a word is no name. But a run
// of `_` at a word's edge is Markdown's _emphasis_ or __strong__ around a name, which counts (#68)
const BEFORE = "(?<![\\p{L}\\p{N}])(?<![\\p{L}\\p{N}]_+)(?<!\\p{N}[.,])";
const AFTER = "(?![\\p{L}\\p{N}])(?!_+[\\p{L}\\p{N}])(?![.,]\\p{N})";

/**
 * Letters of the scripts that write no space between words, or put a particle right after a name
 * (`김민준을`, `Ide를`): for the recap check alone (RedactOptions.unspaced), a name of two
 * characters or more that stands next to one is a word there. Player views keep word edges there:
 * they would mask ordinary words (`지수함수` beside a hidden `지수`).
 */
const UNSPACED_CLASS =
  "[\\p{Script=Hangul}\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}]";
const UNSPACED_IN = new RegExp(UNSPACED_CLASS, "u");

/**
 * A whole-word match of any of `keys` in a foldOf text, across seams; with `unspaced`, a key of
 * two characters or more needs no word edge on a side where a letter of an UNSPACED_CLASS script
 * stands. `keysOf`: the keys a match reads as, the one it is written as first.
 */
interface Words {
  /** The expression to search a fold with: the plainest one its characters allow. */
  readonly in: (folded: string, unspaced?: boolean) => RegExp;
  readonly keysOf: (match: string) => readonly string[];
  /**
   * The matches of the keys no fold reads (LEGACY_KEY: a name of nothing but marks), found in
   * `text` as written at the word edges of the matching before #68.
   */
  readonly legacy: (text: string) => readonly FoldMatch[];
}
const wholeWords = (keys: Iterable<string>): Words => {
  const all = [...new Set(keys)]
    .filter((k) => k !== "")
    .sort((a, b) => b.length - a.length);
  const sorted = all.filter((k) => !LEGACY_KEY.test(k));
  const marksOnly = all.filter((k) => LEGACY_KEY.test(k));
  const marksRe =
    marksOnly.length === 0
      ? null
      : new RegExp(
          `${BEFORE}(?:${marksOnly.map(escapeRe).join("|")})${AFTER}`,
          "giu",
        );
  // the keys a match may read as besides itself (readsAs), found by walking a trie of the keys
  // with each letter of the match read as the letters that may stand for it
  interface Node {
    readonly next: Map<string, Node>;
    key?: string;
  }
  const trie: Node = { next: new Map() };
  const rank = new Map<string, number>();
  let twoWayKeys = false;
  sorted.forEach((k, i) => {
    rank.set(k, i);
    if (TWO_WAY_IN.test(k)) twoWayKeys = true;
    let node = trie;
    for (const ch of k) {
      const n = node.next.get(ch) ?? { next: new Map() };
      node.next.set(ch, n);
      node = n;
    }
    node.key = k;
  });
  const long = sorted.filter((k) => [...k].length >= 2);
  const short = sorted.filter((k) => [...k].length < 2);
  const re = (seams: boolean, twoWay: boolean, unspaced: boolean) => {
    const of = (ks: string[]) =>
      ks.map((k) => foldSource(k, seams, twoWay)).join("|");
    const [before, after] = unspaced
      ? [
          `(?:${BEFORE}|(?<=${UNSPACED_CLASS}))`,
          `(?:${AFTER}|(?=${UNSPACED_CLASS}))`,
        ]
      : [BEFORE, AFTER];
    const parts = [
      ...(long.length === 0 ? [] : [`${before}(?:${of(long)})${after}`]),
      ...(short.length === 0 ? [] : [`${BEFORE}(?:${of(short)})${AFTER}`]),
    ];
    return new RegExp(parts.length === 0 ? "(?!)" : parts.join("|"), "gu");
  };
  const made = new Map<number, RegExp>();
  const known = new Set(sorted);
  const keysRead = (m: string) => {
    let level = [trie];
    for (const ch of m) {
      const next: Node[] = [];
      for (const node of level)
        for (const c of readBy(ch)) {
          const n = node.next.get(c);
          if (n !== undefined) next.push(n);
        }
      level = next;
      if (level.length === 0) break;
    }
    const more = level
      .flatMap((n) => (n.key === undefined || n.key === m ? [] : [n.key]))
      .sort((x, y) => (rank.get(x) ?? 0) - (rank.get(y) ?? 0));
    return known.has(m) ? [m, ...more] : more.length > 0 ? more : [m];
  };
  const readAs = new Map<string, readonly string[]>();
  return {
    in: (f, near = false) => {
      const seams = f.includes(SEAM);
      const twoWay = TWO_WAY_IN.test(f);
      const unspaced = near && UNSPACED_IN.test(f);
      const at = (seams ? 1 : 0) + (twoWay ? 2 : 0) + (unspaced ? 4 : 0);
      const r = made.get(at) ?? re(seams, twoWay, unspaced);
      made.set(at, r);
      return r;
    },
    legacy: (text) =>
      marksRe === null
        ? NONE_MATCH
        : [...text.matchAll(marksRe)].map((m) => {
            const k =
              marksOnly.find((t) => t === written(m[0])) ??
              marksOnly.find((t) =>
                new RegExp(`^${escapeRe(t)}$`, "iu").test(m[0]),
              ) ??
              written(m[0]);
            return {
              k,
              ks: [k],
              from: m.index,
              to: m.index + m[0].length,
              own: m.index + m[0].length,
              word: m[0],
            };
          }),
    keysOf: (m) => {
      if (!twoWayKeys && !TWO_WAY_IN.test(m)) return [m];
      const seen = readAs.get(m);
      if (seen !== undefined) return seen;
      if (readAs.size >= 4096) readAs.clear();
      const r = keysRead(m);
      readAs.set(m, r);
      return r;
    },
  };
};

/** Whether `text` holds `term` as a whole word, in any variant its fold reads through. */
export function hasWord(text: string, term: string): boolean {
  if (key(term) === "") return false;
  const f = foldOf(text.normalize("NFC")).text;
  return wholeWords([key(term)])
    .in(f)
    .test(f);
}

/**
 * Whether `text` holds `term` joined to a letter of a script that writes no spaces at least once:
 * the recap check's reading (RedactOptions.unspaced) finds it more often than whole words do.
 * Player views show it there.
 */
export function hasJoinedWord(text: string, term: string): boolean {
  if (key(term) === "") return false;
  const f = foldOf(text.normalize("NFC")).text;
  const words = wholeWords([key(term)]);
  const count = (unspaced: boolean) =>
    f.match(words.in(f, unspaced))?.length ?? 0;
  return count(true) > count(false);
}

/**
 * The whole-word matches of `words` in `text` (`unspaced`: as Words.in): each match's key, the
 * keys it reads as, and the text it was read from, as written, with where it is in `text` (NFC):
 * from `from` to `to`, `own` where its last letter ends.
 */
function* foldMatches(
  text: string,
  words: Words,
  unspaced = false,
): Generator<FoldMatch, void, boolean | undefined> {
  const f = foldOf(text);
  // a copy where the expression is in use: a replacer runs again inside its own loop (resolving a
  // shown-as)
  const made = words.in(f.text, unspaced);
  const re = BUSY.has(made) ? new RegExp(made) : made;
  BUSY.add(re);
  re.lastIndex = 0;
  try {
    yield* merged(matchesIn(text, f, words, re), words.legacy(text));
  } finally {
    BUSY.delete(re);
  }
}
const BUSY = new WeakSet<RegExp>();
/** The matches of the fold and those of the keys no fold reads, in the order they begin. */
function* merged(
  folded: Generator<FoldMatch, void, boolean | undefined>,
  extra: readonly FoldMatch[],
): Generator<FoldMatch, void, boolean | undefined> {
  let r = folded.next();
  let i = 0;
  while (!r.done || i < extra.length) {
    const e = extra[i];
    if (e !== undefined && (r.done || e.from <= r.value.from)) {
      yield e;
      i++;
    } else if (!r.done) {
      const left = yield r.value;
      r = folded.next(left);
    }
  }
}
const NONE: readonly string[] = [];
const NONE_MATCH: readonly FoldMatch[] = [];
function* matchesIn(
  text: string,
  f: Folded,
  words: Words,
  re: RegExp,
): Generator<FoldMatch, void, boolean | undefined> {
  for (let m = re.exec(f.text); m !== null; m = re.exec(f.text)) {
    const end = m.index + m[0].length;
    const from = f.from === null ? m.index : (f.from[m.index] ?? 0);
    const to = f.to === null ? end : (f.to[end - 1] ?? from);
    const ks = words.keysOf(m[0].split(SEAM).join(""));
    // where its last letter as written ends, before the accents and invisible characters after it
    // that the fold reads through
    const at = f.from === null ? end - 1 : (f.from[end - 1] ?? from);
    const left = yield {
      k: ks[0] ?? "",
      ks,
      from,
      to,
      own: Math.min(to, at + ((text.codePointAt(at) ?? 0) > 0xffff ? 2 : 1)),
      word: text.slice(from, to),
    };
    // a match its reader left as written (a word of a name in lower case) hides no other one that
    // begins inside it (`е́́​ѕ́h́ї` beside a hidden `Es` and a secret `shi`)
    if (left === true)
      re.lastIndex =
        m.index + ((f.text.codePointAt(m.index) ?? 0) > 0xffff ? 2 : 1);
    else if (f.from !== null) {
      // a match that holds part of what one character reads as (`c/o` of `℅`) leaves the rest of
      // it to the names that begin there (`oak` in `c/oak`): the search goes on from inside it, so
      // the replacer covers the whole character for each
      for (let i = m.index + 1; i < end; i++)
        if (f.from[i] === f.from[i - 1]) {
          re.lastIndex = i;
          break;
        }
    }
  }
}
interface FoldMatch {
  readonly k: string;
  readonly ks: readonly string[];
  readonly from: number;
  readonly to: number;
  readonly own: number;
  readonly word: string;
}

/** Whether a variant of a name, as written, begins with a capital. */
const capital = (word: string) => /^\p{Lu}/u.test(seenForm(word));

interface Keep {
  readonly core: string;
  readonly at: number;
}
const WORDISH = /[\p{L}\p{N}_]/u;
const NUMERIC = /^[+-]?\p{N}+(?:[.,]\p{N}+)?$/u;
const PART_BEFORE = /(?:[\p{L}\p{N}_]-|\p{N}:)$/u;
const PART_AFTER = /^(?:-[\p{L}\p{N}]|:\p{N})/u;
const inBookkeeping = (text: string, at: number, word: string) =>
  NUMERIC.test(word) &&
  (PART_BEFORE.test(text.slice(Math.max(0, at - 2), at)) ||
    PART_AFTER.test(text.slice(at + word.length, at + word.length + 2)));
const ARTICLE_BEFORE = /(^|[^\p{L}\p{N}_])(a|an|the)(\s+)$/iu;
const STARTS_WITH_ARTICLE = /^(a|an|the)\s/i;

interface ReplaceOptions {
  readonly bookkeeping?: boolean;
  /** Leaves alone a match written so (`written`). */
  readonly skip?: (written: string) => boolean;
  readonly unspaced?: boolean;
}

/** The marks the forms of each key are written with at their start and end (`leads`, `tails`). */
interface Marks {
  readonly leads: ReadonlyMap<string, ReadonlySet<string>>;
  readonly tails: ReadonlyMap<string, ReadonlySet<string>>;
}

function replacer(
  terms: ReadonlyMap<string, string>,
  keeps: ReadonlyMap<string, readonly Keep[]> = new Map(),
  cased: ReadonlyMap<string, readonly boolean[]> = new Map(),
  nameOnly: ReadonlySet<string> = new Set(),
  // whether a match of a key (`word`, as written, from `from` to `to` in `text`) is not the name or
  // value the key stands for
  leave: (
    term: string,
    word: string,
    text: string,
    from: number,
    to: number,
  ) => boolean = () => false,
  // what a key stands for: a match that reads as keys standing for different things (`Νina`
  // beside a hidden Nina and a hidden Vina) reads [hidden]
  owner: (term: string) => unknown = (t) => terms.get(t),
  // the marks a name or value written with a key begins and ends with, which the fold reads
  // through: a match takes them along where they stand right before or after it at a word's edge,
  // as the match of the whole name did before #68
  marks: Marks = { leads: new Map(), tails: new Map() },
) {
  if (terms.size === 0)
    return (
      text: string,
      _get?: (term: string, asWord: boolean) => string | null,
      _opts?: ReplaceOptions,
    ) => text.normalize("NFC");
  // terms are keys, matched in the text's fold: every variant a reader cannot tell from the name or
  // value (case, accents, width, invisible characters, look-alikes; issue #68)
  const re = wholeWords(terms.keys());
  // a match with the marks its name is written with before it: the name as written
  const withLead = (
    text: string,
    t: string,
    from: number,
    floor: number,
    spelt: string,
  ) => {
    for (const m of marks.leads.get(t) ?? NONE)
      if (from - m.length >= floor && text.startsWith(m, from - m.length))
        return written(m) + spelt;
    return spelt;
  };
  // as written, as a reader of the text sees it: a keep never leaves more than it did by its key
  const fits = (text: string, at: number, k: Keep) => {
    const start = at - k.at;
    const end = start + k.core.length;
    if (start < 0 || end > text.length) return false;
    if (written(text.slice(start, end)) !== written(k.core)) return false;
    return (
      !WORDISH.test(text.slice(start - 1, start) || " ") &&
      !WORDISH.test(text.slice(end, end + 1) || " ")
    );
  };
  return (
    input: string,
    get?: (term: string, asWord: boolean) => string | null,
    opts: ReplaceOptions = {},
  ) => {
    const text = input.normalize("NFC");
    let out = "";
    let last = 0;
    let pending: { readonly at: number; readonly marks: string } | undefined;
    const matches = foldMatches(text, re, opts.unspaced);
    // whether the match before was left as written
    let left = false;
    for (let r = matches.next(); !r.done; r = matches.next(left)) {
      const { ks: all, from, to, own, word } = r.value;
      // as written (`written`), for what is told apart by its spelling
      const spelt = written(word);
      left = true;
      // a match inside what an earlier one replaced (a `℀` read as `a/c`) is replaced already
      if (to <= last) continue;
      const at = Math.max(from, last);
      if (opts.skip?.(spelt)) continue;
      // the keys it may be: a match that reads as more than one key is left only where each would
      // leave it
      const ks = all.filter(
        (t) =>
          !(keeps.get(t) ?? []).some((k) => fits(text, at, k)) &&
          !leave(t, withLead(text, t, from, last, spelt), text, from, to) &&
          // a word of a hidden name counts only where it is written as a name ("Vell" of "Mara
          // Vell"): in lower case it is an ordinary word (issue #66)
          !(nameOnly.has(t) && !capital(word)),
      );
      const t = ks[0];
      if (t === undefined) continue;
      if (opts.bookkeeping && inBookkeeping(text, at, word)) continue;
      if (at > 0 && written(text.slice(at - 1, to + 1)) === HIDDEN) continue;
      // a name written with a capital, met with a word of it in lower case, may be ordinary words
      // ("will" for "Will"): it is hidden, never shown as the name's disguise, which would tell
      // the party whose name it is and that they exist (issue #66). `get` decides; without one it
      // is hidden.
      const caps = cased.get(t);
      const asWord =
        caps !== undefined &&
        runsOf(seenForm(word)).some(
          (r, i) => caps[i] === true && !/^\p{Lu}/u.test(r),
        );
      const got =
        ks.length > 1 && ks.some((o) => owner(o) !== owner(t))
          ? HIDDEN
          : get
            ? get(t, asWord)
            : asWord
              ? undefined
              : terms.get(t);
      // null: the term stays as it is written, whole
      if (got === null) {
        left = false;
        continue;
      }
      let rep = got ?? HIDDEN;
      // The marks the name is written with at its start, and at its end, are part of it: taken
      // along where a word's edge stands beside them, as the match before #68 of the whole name
      // did.
      const leads = [...(marks.leads.get(t) ?? NONE)].filter(
        (m) => at - m.length >= last && text.startsWith(m, at - m.length),
      );
      // ...or where one stands once the matches before are replaced (the matching before #68 read
      // the name in its second pass)
      const lead =
        leads.find((m) => edgeAt(EDGE_BEFORE, text, at - m.length)) ??
        leads.find((m) => {
          const before = out + text.slice(last, at - m.length);
          return edgeAt(EDGE_BEFORE, before, before.length);
        });
      const tails = [...(marks.tails.get(t) ?? NONE)].filter((m) =>
        text.startsWith(m, own),
      );
      const tail = tails.find((m) => edgeAt(EDGE_AFTER, text, own + m.length));
      // Other marks beside it are taken along only where nothing but a space or the text's end
      // stands beyond them: a letter, a digit or a sign next to what replaces it would be a word's
      // edge lost for a name or a value that begins or ends there (`Elenaัfire-opal`), which
      // the match before #68 left as it was. A mark left on a shown-as is no leak.
      const start = Math.min(
        marksBefore(text, at, last),
        at - (lead?.length ?? 0),
      );
      const after = marksAfter(text, to);
      const end =
        after === text.length || SPACE.test(text.charAt(after))
          ? after
          : Math.max(own + (tail?.length ?? 0), at);
      let head = text.slice(last, start);
      // the marks a name ends with, left because a letter followed them, go with it when what
      // follows them is replaced by this match, and ends at an edge: the second pass before #68
      // reads the name there
      if (
        pending !== undefined &&
        last === pending.at &&
        head.startsWith(pending.marks) &&
        edgeAt(EDGE_AFTER, head.slice(pending.marks.length) + rep, 0)
      )
        head = head.slice(pending.marks.length);
      pending =
        tail === undefined && end === own && tails[0] !== undefined
          ? { at: end, marks: tails[0] }
          : undefined;
      const art = ARTICLE_BEFORE.exec(head);
      if (art && STARTS_WITH_ARTICLE.test(rep)) {
        const article = groupAt(art, 2);
        head = head.slice(
          0,
          head.length - article.length - groupAt(art, 3).length,
        );
        if (/^\p{Lu}/u.test(article))
          rep = rep.charAt(0).toUpperCase() + rep.slice(1);
      }
      out += head + rep;
      last = end;
      left = false;
    }
    return out + text.slice(last);
  };
}

const MARK_BEFORE = /\p{M}$/u;
const MARK_AFTER = /^\p{M}/u;
// a word's edge, as a match needs one (BEFORE, AFTER), at a place in a text
const EDGE_BEFORE = new RegExp(BEFORE, "uy");
const EDGE_AFTER = new RegExp(AFTER, "uy");
const edgeAt = (edge: RegExp, text: string, at: number) => {
  edge.lastIndex = at;
  return edge.test(text);
};
/** The marks and invisible characters right after a match. */
const TRAILING = /[\p{M}\p{Default_Ignorable_Code_Point}]+/uy;
/**
 * Where the run of combining marks right before `at` in `text` starts, not before `floor`: only
 * where the text's start or a space stands before the run. After a letter they are that letter's
 * (`कमला`'s vowel sign, a variation selector after a secret), and stay with it; after a sign or
 * after what an earlier match replaced, what stands there would meet what replaces this match.
 */
const marksBefore = (text: string, at: number, floor: number) => {
  let i = at;
  for (;;) {
    const m = MARK_BEFORE.exec(text.slice(Math.max(floor, i - 2), i));
    if (m === null) break;
    i -= m[0].length;
  }
  return i === at || !(i === 0 || (i > floor && SPACE.test(text.charAt(i - 1))))
    ? at
    : i;
};
const SPACE = /^\s$/u;
/** Where the run of combining marks at `at` in `text` ends. */
const marksAfter = (text: string, at: number) => {
  let i = at;
  for (;;) {
    const m = MARK_AFTER.exec(text.slice(i, i + 2));
    if (m === null) return i;
    i += m[0].length;
  }
};

const STOP_WORDS = new Set(["a", "an", "the", "of", "and"]);
const wordsOf = (spell: (name: string) => string | null) => (s: string) =>
  (spell(s) ?? "").split("-").filter((w) => w !== "" && !STOP_WORDS.has(w));

const normalName = (s: string) => stripControl(s).normalize("NFC");

const NAME_WORD = /[\p{L}\p{N}]+/gu;
const runsOf = (s: string) =>
  [...normalName(s).matchAll(NAME_WORD)].map((m) => m[0]);

/**
 * The words of a hidden name of more than one word that player views hide on their own where
 * they are written as a name ("Mara" and "Vell" of "Mara Vell", issue #66): each that begins with
 * a capital, has at least MIN_REDACTED characters and is not a word of Bardo's own output.
 */
export function nameWords(name: string): string[] {
  const words = runsOf(name);
  return words.length < 2
    ? []
    : words.filter(
        (w) =>
          /^\p{Lu}/u.test(w) &&
          w.length >= MIN_REDACTED &&
          !PROTOCOL_WORDS.has(w.toLowerCase()),
      );
}

/** Whether `text` holds `word` written as a name: as a whole word that begins with a capital. */
const writtenAsName = (text: string, word: string) =>
  key(word) !== "" &&
  [...foldMatches(normalName(text), wholeWords([key(word)]))].some((m) =>
    capital(m.word),
  );

/**
 * Whether an entity's id gives away the name it hides behind shown_as: the id holds a word of
 * its name or aliases that its shown_as does not hold (review r3 F5).
 */
export function idRevealsName(
  h: Pick<EntityHeader, "id" | "name" | "aliases" | "shownAs">,
): boolean {
  const shownAs = h.shownAs;
  if (shownAs === undefined) return false;
  const parts = h.id.split(/[-_]/);
  return [slugify, slugifyUnspelled].some((spell) => {
    const words = wordsOf(spell);
    const shown = new Set(words(shownAs));
    return [h.name, ...(h.aliases ?? [])]
      .flatMap(words)
      .some((w) => !shown.has(w) && parts.includes(w));
  });
}

const withoutArticle = (s: string) =>
  s
    .replace(/^\s*(a|an|the)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Whether an entity's shown_as holds its name or an alias (without a leading article), as a
 * whole word or phrase, or a word of it written as a name (nameWords): such a shown_as hides
 * nothing (playtest finding 10a, issue #66).
 */
export function nameInShownAs(
  h: Pick<EntityHeader, "name" | "shownAs"> & {
    readonly aliases?: readonly string[] | undefined;
  },
): boolean {
  if (h.shownAs === undefined) return false;
  const shown = h.shownAs.replace(/\s+/g, " ");
  return [h.name, ...(h.aliases ?? [])].some((n) => {
    const bare = withoutArticle(n);
    return (
      (bare !== "" && hasWord(shown, bare)) ||
      nameWords(n).some((w) => writtenAsName(shown, w))
    );
  });
}

type Disguised = Pick<EntityHeader, "id" | "name" | "shownAs"> & {
  readonly aliases?: readonly string[] | undefined;
};

/**
 * Whether `a`'s shown_as holds the hidden name (or an alias) of another entity `b` that hides
 * behind a shown_as: replacing b's name with a's shown_as would then name b, so a disguise name
 * must not hold any hidden name.
 */
export function shownAsHoldsOtherName(a: Disguised, b: Disguised): boolean {
  if (a.shownAs === undefined || b.shownAs === undefined || a.id === b.id)
    return false;
  const shown = a.shownAs.replace(/\s+/g, " ");
  return [b.name, ...(b.aliases ?? [])].some((n) => {
    const bare = withoutArticle(n);
    return bare !== "" && hasWord(shown, bare);
  });
}

/**
 * What a player view must keep hiding about one entity: its real names while it has shown_as,
 * and its secret values. Every event that writes or adopts an entity file keeps this for the
 * file's before and after content (EventLine.protect), so history and knowledge stay redacted
 * after the entity is undone or deleted (review r3 F3).
 */
export interface Protected {
  readonly id: string;
  readonly names: readonly string[];
  readonly shownAs?: string;
  readonly secrets: readonly string[];
  /**
   * The entity this one never stood apart from (an undone split's part, retiredOf): its
   * protection lifts as that one's does. Never kept in the log.
   */
  readonly of?: string;
}

/**
 * What is worked out once per header: a frozen header (as the store hands them out) never
 * changes, so a lens built again over the same entities does not walk every header again.
 */
const once = <T>(f: (h: EntityHeader) => T) => {
  const memo = new WeakMap<EntityHeader, T>();
  return (h: EntityHeader): T => {
    if (!Object.isFrozen(h)) return f(h);
    if (memo.has(h)) return memo.get(h) as T;
    const v = f(h);
    memo.set(h, v);
    return v;
  };
};

/** A header's secrets, and its facts that hold a secret token, each with its token. */
const secretTokensOf = once((h: EntityHeader) => {
  const out: { k: string; v: string; t: string; fact: boolean }[] = [];
  for (const [k, v] of Object.entries(h.secret)) {
    const t = secretToken(v);
    if (t !== null) out.push({ k, v: String(v), t, fact: false });
  }
  for (const [k, v] of Object.entries(h.facts)) {
    const t = secretToken(v);
    if (t !== null) out.push({ k, v: String(v), t, fact: true });
  }
  return out;
});

export const protectedOf = once(protectionOf);

/** A header's id, name and aliases, each whole and word by word, as name terms are keyed. */
const nameKeysOf = once((h: EntityHeader) =>
  [h.id, h.name, ...(h.aliases ?? [])].flatMap((n) => [
    key(n.trim()),
    ...runsOf(n).map(key),
  ]),
);

function protectionOf(h: EntityHeader): Protected | null {
  return normalProtected({
    id: h.id,
    names: h.shownAs === undefined ? [] : [h.name, ...(h.aliases ?? [])],
    ...(h.shownAs === undefined ? {} : { shownAs: h.shownAs }),
    secrets: Object.values(h.secret).map(String),
  });
}

/**
 * A protection with its names, shown_as and secrets normalized the way output is sanitized:
 * control and invisible characters stripped, so the protection matches the
 * output it guards. A secret that is too short or not searchable once normalized is dropped,
 * as secretToken drops it. Null when nothing is left to hide.
 */
export function normalProtected(p: Protected): Protected | null {
  const secrets = [
    ...new Set(
      p.secrets.map(secretToken).filter((t): t is string => t !== null),
    ),
  ];
  const shownAs =
    p.shownAs === undefined || normalName(p.shownAs).trim() === ""
      ? undefined
      : normalName(p.shownAs);
  if (shownAs === undefined && secrets.length === 0) return null;
  return {
    id: p.id,
    ...(p.of === undefined ? {} : { of: p.of }),
    names:
      shownAs === undefined
        ? []
        : p.names.map(normalName).filter((n) => n.trim() !== ""),
    ...(shownAs === undefined ? {} : { shownAs }),
    secrets,
  };
}

/** Validates a Protected entry read back from the event log. */
export function isProtected(x: unknown): x is Protected {
  return (
    isRecord(x) &&
    typeof x.id === "string" &&
    isStringArray(x.names) &&
    isStringArray(x.secrets) &&
    (x.shownAs === undefined || typeof x.shownAs === "string")
  );
}

/** What add and check say of a hidden name a player view cannot always tell from other text. */
export const NAME_CLASH_TEXT = {
  HIDDEN_NAME_SHARED:
    "Another entity hides behind the same name (or alias), so player views cannot tell which one the name means: they show [hidden] for it, never either shown_as. Give one of them another name.",
  HIDDEN_NAME_COMMON:
    "A name hidden behind shown_as, or a word of it, is also an ordinary word of the campaign's text or another entity's name (or a word of one). Player views show [hidden] for it where it may mean something else, but where it begins a sentence they show the shown_as, which tells the party whose name that word is. Prefer a hidden name that is not an ordinary word and is no other entity's name.",
} as const;

/**
 * The checker of the names hidden behind shown_as against the campaign (issue #66): for an entity
 * that hides behind one, HIDDEN_NAME_SHARED when another entity in `headers` hides behind the
 * same name or alias, else HIDDEN_NAME_COMMON when its name or an alias, or a word of one
 * (nameWords), is a word `texts` hold in lower case (an ordinary word of the campaign) or a name
 * of another entity in `headers`, or a word of one; else null.
 */
export function nameClashes(
  headers: Iterable<EntityHeader>,
  texts: Iterable<string>,
): (h: EntityHeader) => keyof typeof NAME_CLASH_TEXT | null {
  const ordinary = new Set<string>();
  for (const t of texts)
    for (const w of runsOf(t)) if (/^\p{Ll}/u.test(w)) ordinary.add(key(w));
  const named = new Map<string, Set<string>>();
  const hiding = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, k: string, id: string) =>
    m.set(k, (m.get(k) ?? new Set()).add(id));
  for (const h of headers) {
    for (const k of nameKeysOf(h)) add(named, k, h.id);
    if (h.shownAs !== undefined)
      for (const n of [h.name, ...(h.aliases ?? [])])
        add(hiding, key(n.trim()), h.id);
  }
  const other = (m: Map<string, Set<string>>, k: string, id: string) =>
    [...(m.get(k) ?? [])].some((o) => o !== id);
  // a word the views would read as the key, through a two-way letter too (`ένα` for `Eva`)
  const ordinaryWords = wholeWords(ordinary);
  const namedWords = wholeWords(named.keys());
  return (h) => {
    if (h.shownAs === undefined) return null;
    const names = [h.name, ...(h.aliases ?? [])];
    if (names.some((n) => other(hiding, key(n.trim()), h.id)))
      return "HIDDEN_NAME_SHARED";
    return names
      .flatMap((n) => [key(n.trim()), ...nameWords(n).map(key)])
      .some(
        (k) =>
          ordinaryWords.keysOf(k).some((w) => ordinary.has(w)) ||
          namedWords.keysOf(k).some((w) => other(named, w, h.id)),
      )
      ? "HIDDEN_NAME_COMMON"
      : null;
  };
}

/**
 * For each secret token some viewer has learned, the entities whose current secret holds it and
 * is learned. A token is shown only when every protection that holds it, current or retired,
 * belongs to one of those entities: a value another entity also keeps secret stays hidden.
 */
function learnedSecrets(
  entities: ReadonlyMap<string, Entity>,
  knows: (entity: string, key: string, value: string) => boolean,
): Map<string, Set<string>> {
  const learned = new Map<string, Set<string>>();
  const unlearned = new Set<string>();
  for (const [id, e] of entities) {
    for (const { k, v, t, fact } of secretTokensOf(e.header)) {
      // A secret revealed with bardo set --reveal is an open fact now; its old protection is
      // lifted only for a viewer who learned that value (who saw the reveal, or was told).
      if (fact) {
        if (knows(id, k, v))
          learned.set(
            written(t),
            new Set([...(learned.get(written(t)) ?? []), id]),
          );
      } else if (!knows(id, k, v)) unlearned.add(`${id}\u0000${written(t)}`);
      else
        learned.set(
          written(t),
          new Set([...(learned.get(written(t)) ?? []), id]),
        );
    }
  }
  for (const [t, ids] of learned)
    for (const id of ids) if (unlearned.has(`${id}\u0000${t}`)) ids.delete(id);
  return learned;
}

export function makeLens(
  spec: ViewSpec,
  world: {
    readonly config: CampaignConfig;
    readonly entities: ReadonlyMap<string, Entity>;
    readonly claims: readonly Claim[];
    readonly retired?: readonly Protected[];
    /** The party's knowledge (viewClaims of the party), for a --gm view's partyName. */
    readonly partyClaims?: readonly Claim[];
  },
): Lens {
  if (spec.kind === "gm") {
    const real = (id: string, header?: Pick<EntityHeader, "name">) => ({
      id,
      name: world.entities.get(id)?.header.name ?? header?.name ?? id,
    });
    const partyName = partyNameOf(spec, world, {
      knows: () => true,
      display: real,
    });
    const gm = {
      kind: "gm",
      view: "gm",
      viewers: [],
      party: world.config.party,
      knows: () => true,
      display: (id, header) => ({
        id,
        name: partyName(id, header) ?? real(id, header).name,
      }),
      redact: (t) => t,
      mainRedact: (t) => t,
      redactValue: (v) => v,
      hides: () => false,
      fixedWordHits: () => [],
      tokenize: (t) => t,
      textName: (id, stamp) =>
        [
          world.entities.get(id)?.header.name ?? "",
          ...(world.retired ?? []).flatMap((p) => (p.id === id ? p.names : [])),
        ].find((n) => nameStamp(n) === stamp) ?? id,
    } satisfies Omit<Lens, "partyName">;
    return { ...gm, partyName };
  }
  const viewers = spec.kind === "party" ? world.config.party : [spec.id];
  const nameKey = (n: string) => key(n.trim());
  const learned = (id: string, name: string) => {
    const now = world.entities.get(id)?.header.name;
    return (
      (viewers.includes(id) &&
        now !== undefined &&
        written(now.trim()) === written(name.trim())) ||
      viewers.some((v) => knowsName(world.claims, v, id, name, now))
    );
  };
  const current = [...world.entities.values()].flatMap((e) => {
    const p = protectedOf(e.header);
    return p ? [p] : [];
  });
  const all = [...(world.retired ?? []), ...current].flatMap((p) => {
    const n = normalProtected(p);
    return n ? [n] : [];
  });
  const lifted = (p: Protected) => {
    if (p.shownAs === undefined) return true;
    const name = p.names[0];
    return (
      name !== undefined &&
      (learned(p.id, name) || (p.of !== undefined && learned(p.of, name)))
    );
  };
  const latestNamed = (id: string) =>
    all.findLast((p) => p.id === id && p.shownAs !== undefined);
  const ways = wayKnowledge(world.claims, viewers);
  // a secret place is no view's until a viewer discovered it, or stands in it (world/ways.ts)
  const unfound = (h: EntityHeader) =>
    h.kind === "place" &&
    h.hidden === true &&
    !ways.knowsPlace(h.id) &&
    !viewers.some((v) => world.entities.get(v)?.header.at === h.id);
  const knows = (id: string) => {
    const e = world.entities.get(id);
    if (e) return e.header.shownAs === undefined || learned(id, e.header.name);
    const p = latestNamed(id);
    return p === undefined || lifted(p);
  };
  const known = learnedSecrets(world.entities, (id, k, v) =>
    viewers.some((viewer) => knowsSecret(world.claims, viewer, id, k, v)),
  );
  const secrets = new Map<string, string>();
  const learnedOf = (t: string, p: Protected) => {
    const ids = known.get(written(t));
    return ids?.has(p.id) || (p.of !== undefined && ids?.has(p.of)) === true;
  };
  // the forms each key is written in, and blind to case as a case-blind regular expression is
  const writtenOf = new Map<string, Set<string>>();
  const caselessOf = new Map<string, Set<string>>();
  const marks = {
    leads: new Map<string, Set<string>>(),
    tails: new Map<string, Set<string>>(),
  };
  const writes = (k: string, n: string) => {
    writtenOf.set(k, (writtenOf.get(k) ?? new Set()).add(written(n.trim())));
    caselessOf.set(k, (caselessOf.get(k) ?? new Set()).add(blind(n.trim())));
    const name = normalName(n.trim());
    const add = (m: Map<string, Set<string>>, found: string | undefined) => {
      if (found) m.set(k, (m.get(k) ?? new Set()).add(found));
    };
    if (!LETTER_IN.test(k)) return;
    add(marks.leads, LEADING_MARKS.exec(name)?.[0]);
    // ...and after the last letter the key reads (`कमला͏`'s joiner, not its vowel sign)
    if (MARK_BEFORE.test(name)) {
      const own = foldMatches(name, wholeWords([k])).next().value?.own;
      if (own !== undefined)
        add(marks.tails, ONLY_MARKS.exec(name.slice(own))?.[0]);
    }
  };
  // a key that is one of Bardo's words or a single letter, of a name or value that is not, is
  // hidden in the variants of that name or value, never as that word (`to` of `Tô`)
  const bare = (k: string, w: string) =>
    w === k &&
    (k.length < MIN_REDACTED || PROTOCOL_WORDS.has(k)) &&
    !writtenOf.get(k)?.has(k);
  for (const p of all)
    for (const t of p.secrets)
      if (key(t) !== "" && !learnedOf(t, p)) {
        secrets.set(key(t), HIDDEN);
        writes(key(t), t);
      }
  const hideSecrets = replacer(
    secrets,
    undefined,
    undefined,
    undefined,
    (k, w) => bare(k, w),
    undefined,
    marks,
  );
  const terms = new Map(secrets);
  const kinds = new Map<string, string>();
  const tokenOf = new Map<string, string | null>();
  const cased = new Map<string, readonly boolean[]>();
  // a hidden name that is a name the view knows another entity by, or a word of one, may mean
  // that entity: it reads [hidden], never the shown-as (issue #66)
  const knownWords = new Set<string>();
  // ...as written: a word of a hidden name that is one of these as written is that entity's
  const knownWritten = new Set<string>();
  // ...and blind to case: a text written so, as no hidden name is, means the known entity
  const knownBlind = new Set<string>();
  const knownNames: string[] = [];
  // only an entity whose name meets a hidden name's word can matter
  const hiddenKeys = new Set(
    all.flatMap((p) =>
      p.shownAs === undefined
        ? []
        : p.names.flatMap((n) => [nameKey(n), ...runsOf(n).map(key)]),
    ),
  );
  for (const [id, e] of world.entities)
    if (nameKeysOf(e.header).some((k) => hiddenKeys.has(k)) && knows(id)) {
      for (const k of nameKeysOf(e.header)) knownWords.add(k);
      for (const n of [e.header.name, ...(e.header.aliases ?? [])]) {
        knownNames.push(normalName(n));
        for (const w of [n.trim(), ...runsOf(n)]) knownWritten.add(written(w));
        for (const w of [n.trim(), ...n.trim().split(/\s+/)])
          knownBlind.add(blind(w));
      }
    }
  for (const p of all) {
    if (p.shownAs === undefined || lifted(p)) continue;
    const shown = hideSecrets(p.shownAs);
    const [name = p.id, ...aliases] = p.names;
    const reveals = idRevealsName({
      id: p.id,
      name,
      aliases,
      shownAs: p.shownAs,
    });
    for (const n of reveals ? [...p.names, p.id] : p.names)
      if (nameKey(n) !== "" && !secrets.has(nameKey(n))) {
        const k = nameKey(n);
        const was = tokenOf.get(k);
        // ...as does a name another hidden entity hides behind with another shown-as
        const other =
          knownWords.has(k) ||
          (was !== undefined && was !== p.id && terms.get(k) !== shown);
        terms.set(k, other ? HIDDEN : shown);
        if (/^\p{Lu}/u.test(n.trim()))
          cased.set(
            k,
            runsOf(n).map((r) => /^\p{Lu}/u.test(r)),
          );
        kinds.set(k, world.entities.get(p.id)?.header.kind ?? "");
        tokenOf.set(
          k,
          !knownWords.has(k) && (was === undefined || was === p.id)
            ? p.id
            : null,
        );
        writes(k, n);
      } else if (nameKey(n) !== "") {
        // a name that is a secret value's key reads as the secret, but it is written with its own
        // marks too (a name `́To` beside a secret `Tô`)
        writes(nameKey(n), n);
      }
  }
  // each word of a hidden name of more than one, where it is written as a name, reads [hidden]
  const nameOnly = new Set<string>();
  for (const p of all) {
    if (p.shownAs === undefined || lifted(p)) continue;
    for (const w of p.names.flatMap(nameWords)) {
      const k = key(w);
      if (
        k === "" ||
        secrets.has(k) ||
        knownWritten.has(written(w)) ||
        tokenOf.get(k) === p.id
      )
        continue;
      writes(k, w);
      if (!terms.has(k)) nameOnly.add(k);
      else if (!nameOnly.has(k)) tokenOf.set(k, null);
      terms.set(k, HIDDEN);
    }
  }
  const keeps = new Map<string, Keep[]>();
  const keep = (k: string, core: string, at: number) =>
    keeps.set(k, [...(keeps.get(k) ?? []), { core, at }]);
  const own = new Map<string, Set<string>>();
  for (const p of all) {
    if (p.shownAs === undefined || lifted(p)) continue;
    const names = p.names
      .map(nameKey)
      .filter((k) => terms.get(k) !== undefined);
    own.set(p.id, new Set([...(own.get(p.id) ?? []), ...names]));
    const core = withoutArticle(p.shownAs).normalize("NFC");
    for (const k of names) {
      // where the name is written in it as itself, else where a variant of it is
      const at =
        [...(writtenOf.get(k) ?? [])]
          .map(
            (w) =>
              new RegExp(`${BEFORE}${escapeRe(w)}${AFTER}`, "iu").exec(core)
                ?.index,
          )
          .find((i) => i !== undefined) ??
        foldMatches(core, wholeWords([k])).next().value?.from;
      if (at !== undefined) keep(k, core, at);
    }
  }
  const nameRe = terms.size === 0 ? null : wholeWords(terms.keys());
  const ids = new Set([...world.entities.keys(), ...all.map((p) => p.id)]);
  if (nameRe !== null)
    for (const id of ids) {
      if (terms.has(key(id))) continue;
      for (const { k, from } of foldMatches(id, nameRe)) {
        if (secrets.has(k) || nameOnly.has(k)) continue;
        if (own.get(id)?.has(k) || (world.entities.has(id) && knows(id)))
          keep(k, id, from);
        else {
          terms.set(key(id), HIDDEN);
          writes(key(id), id);
        }
      }
    }
  // a known name that holds a hidden one is that entity's name, and reads as it is; one that is the
  // hidden name but for the marks around it (a known `⃣Kai` beside a hidden `⃣Kai`) holds none
  if (nameRe !== null)
    for (const n of knownNames)
      for (const { k, from, to } of foldMatches(n, nameRe))
        if (
          !secrets.has(k) &&
          marksAfter(n, to) - marksBefore(n, from, 0) < n.length
        )
          keep(k, n, from);
  // ...as does a known name, or a word of one, a hidden name only folds onto (`Idé`, or the
  // `Rosé` of `Rosé Marin`, beside a hidden `Ide` or `Rose`): written as it and as no hidden name
  // is, blind to case as a case-blind regular expression is, and a whole word. Written as it
  // means with the marks and invisible characters after it (a hidden `कमला͏` is not a known
  // `कमला`)
  const knownOnly = (k: string, text: string, from: number, to: number) => {
    if (knownBlind.size === 0 || secrets.has(k)) return false;
    TRAILING.lastIndex = to;
    const end = to + (TRAILING.exec(text)?.[0].length ?? 0);
    const word = blind(text.slice(from, end));
    return (
      !secrets.has(k) &&
      knownBlind.has(word) &&
      !caselessOf.get(k)?.has(word) &&
      !WORDISH.test(text.slice(from - 1, from) || " ") &&
      !WORDISH.test(text.slice(end, end + 1) || " ")
    );
  };
  const base = replacer(
    terms,
    keeps,
    cased,
    nameOnly,
    (k, word, text, from, to) => bare(k, word) || knownOnly(k, text, from, to),
    (k) => `${terms.get(k)}${SEAM}${tokenOf.get(k)}`,
    marks,
  );
  const termsIn = (text: string, opts: ReplaceOptions = {}) => {
    const found: string[] = [];
    base(
      text,
      (t) => {
        found.push(t);
        return "";
      },
      opts,
    );
    return found;
  };
  const deps = new Map([...terms].map(([k, v]) => [k, termsIn(v)]));
  const colour = new Map<string, "open" | "done">();
  const looping = new Set<string>();
  const visit = (k: string): boolean => {
    const c = colour.get(k);
    if (c === "done") return looping.has(k);
    if (c === "open") return true;
    colour.set(k, "open");
    let loops = false;
    for (const d of deps.get(k) ?? []) if (visit(d)) loops = true;
    colour.set(k, "done");
    if (loops) looping.add(k);
    return loops;
  };
  for (const k of [...terms.keys()].sort()) visit(k);
  const fallback = (k: string) => {
    const f = kinds.get(k) === "place" ? "somewhere" : "someone";
    return terms.has(f) ? HIDDEN : f;
  };
  const resolved = new Map<string, string>();
  const shownOrHidden = (k: string, asWord: boolean) =>
    asWord ? HIDDEN : resolve(k);
  const resolve = (k: string): string => {
    const done = resolved.get(k);
    if (done !== undefined) return done;
    let r = looping.has(k)
      ? fallback(k)
      : base(terms.get(k) ?? HIDDEN, shownOrHidden);
    if (termsIn(r).length) r = fallback(k);
    resolved.set(k, r);
    return r;
  };
  // the hidden names that are, as written, one of Bardo's words
  const fixedNames = new Set(
    [...terms.keys()]
      .filter((k) => !secrets.has(k))
      .flatMap((k) => [...(writtenOf.get(k) ?? [])])
      .filter((w) => PROTOCOL_WORDS.has(w)),
  );
  const fixedRe =
    fixedNames.size === 0
      ? null
      : new RegExp(
          `${BEFORE}(?:${[...fixedNames]
            .sort((a, b) => b.length - a.length)
            .map(escapeRe)
            .join("|")})${AFTER}`,
          "giu",
        );
  const redactVariants = (text: string, how: RedactOptions = {}) => {
    const opts: ReplaceOptions = {
      bookkeeping: how.bookkeeping === true,
      unspaced: how.unspaced === true,
      ...(how.fixedWords ? { skip: (t: string) => fixedNames.has(t) } : {}),
    };
    let out = base(text, shownOrHidden, opts);
    for (let i = 0; i < 3 && termsIn(out, opts).length; i++)
      out = base(out, shownOrHidden, opts);
    return termsIn(out, opts).length ? base(out, () => HIDDEN, opts) : out;
  };
  // the matching before #68 (mainMatching.ts), built when a text first needs it: a view runs it
  // first and the variant matching on what it left, so it never shows what the old matching hid; a
  // sight is written with it alone
  let main: MainMatching | undefined;
  const asMain = () =>
    (main ??= mainMatching({
      entities: world.entities,
      all,
      lifted,
      knows,
      learnedOf,
      idRevealsName,
      nameWords,
      protocolWords: PROTOCOL_WORDS,
    }));
  const mainRedact = (text: string, how: RedactOptions = {}) =>
    asMain().redact(text, how);
  const redact = (text: string, how: RedactOptions = {}) =>
    redactVariants(mainRedact(text, how), how);
  const tokenize = (text: string) => asMain().tokenize(text);
  const textName = (id: string, stamp: string, asWord = false) => {
    const p = all.findLast(
      (q) => q.id === id && q.names.some((n) => nameStamp(n) === stamp),
    );
    const name = p?.names.find((n) => nameStamp(n) === stamp);
    if (p === undefined || name === undefined) return HIDDEN;
    return p.shownAs === undefined || lifted(p)
      ? redact(name)
      : asWord
        ? HIDDEN
        : redact(hideSecrets(p.shownAs));
  };
  const display = (
    id: string,
    header?: Pick<EntityHeader, "name" | "shownAs">,
  ): Shown => {
    const e = world.entities.get(id)?.header;
    const gone = e ? undefined : latestNamed(id);
    const shownAs = e ? e.shownAs : (gone?.shownAs ?? header?.shownAs);
    const known = e
      ? knows(id)
      : gone
        ? lifted(gone)
        : shownAs === undefined ||
          (header?.name !== undefined && learned(id, header.name));
    if (!known || (e !== undefined && unfound(e)))
      return {
        name: shownAs === undefined ? HIDDEN : redact(hideSecrets(shownAs)),
      };
    // a gone entity that hid nothing: the name the log kept for it (retiredOf), else its id
    const plain = (world.retired ?? []).findLast(
      (p) => p.id === id && p.shownAs === undefined,
    )?.names[0];
    const name = e?.name ?? header?.name ?? gone?.names[0] ?? plain ?? id;
    return { id, name: redact(name) };
  };
  const lens: Omit<Lens, "partyName"> = {
    kind: spec.kind,
    view: viewLabel(spec),
    viewers,
    party: world.config.party,
    knows,
    display,
    redact,
    mainRedact,
    redactValue: (v) => (typeof v === "string" ? redact(v) : v),
    hides: (id, k) => {
      const secret = world.entities.get(id)?.header.secret;
      return secret !== undefined && Object.hasOwn(secret, k.toLowerCase());
    },
    fixedWordHits: (text) =>
      fixedRe === null
        ? []
        : [...text.matchAll(fixedRe)].map(
            (m) => [m.index, m.index + m[0].length] as const,
          ),
    tokenize,
    textName,
  };
  const partyName = partyNameOf(spec, world, lens);
  if (viewLabel(spec) !== "gm") return { ...lens, partyName };
  // a --gm --as view names every entity but the one asked for as the party does until it learns
  // the name, as --gm does
  return {
    ...lens,
    partyName,
    display: (id, header) => {
      const shown = display(id, header);
      const party = viewers.includes(id) ? undefined : partyName(id, header);
      return party === undefined ? shown : { ...shown, name: party };
    },
  };
}

/**
 * Lens.partyName: the party's own lens, made the first time a --gm view asks. Nothing where `view`
 * does not know the name, or names the entity as the party does: it already reads the shown-as.
 */
function partyNameOf(
  spec: ViewSpec,
  world: Parameters<typeof makeLens>[1],
  view: Pick<Lens, "knows" | "display">,
): Lens["partyName"] {
  const { partyClaims } = world;
  if (viewLabel(spec) !== "gm") return () => undefined;
  let party: Lens | undefined;
  return (id, header) => {
    // an entity that is gone (an undone add) keeps the name the party has of it; knowledge the
    // view was not given counts as none
    if (!world.entities.has(id)) {
      party ??= makeLens(
        { kind: "party" },
        { ...world, claims: partyClaims ?? [] },
      );
      const shown = party.display(id, header);
      return shown.id === undefined ? shown.name : undefined;
    }
    if (
      partyClaims === undefined ||
      world.entities.get(id)?.header.shownAs === undefined ||
      !view.knows(id)
    )
      return undefined;
    party ??= makeLens({ kind: "party" }, { ...world, claims: partyClaims });
    if (party.knows(id)) return undefined;
    const name = party.display(id).name;
    return name === view.display(id).name ? undefined : name;
  };
}

/** JSON fields whose values are Bardo's fixed words: never rewritten. */
export const FIXED_FIELDS: ReadonlySet<string> = new Set([
  "action",
  "approval",
  "code",
  "command",
  "hash",
  "kind",
  "mode",
  "op",
  "sign",
  "status",
  "threadStatus",
  "tie",
  "type",
  "view",
  "was",
  "winner",
]);
const BOOKKEEPING_FIELDS = new Set([
  "ts",
  "id",
  "questId",
  "threadId",
  "clueId",
  "event",
  "claim",
  "forgot",
  "rolls",
  "rerollOf",
  "voided",
  "path",
]);
// the ids Bardo makes, as bookkeeping fields hold them: a made id's tail is a number (older
// campaigns) or exactly twelve hex digits, never any run of hex, so `the` or `clad` is no id
export const BARDO_SHAPE = new RegExp(
  `^(?:ev-\\d+|r-\\d+(?:-\\d+|-w\\d+)?|[cg]\\d+|(?:q|th|cl)${MADE_TAIL}(?:-\\d+)?|k_[0-9a-f]{24}|\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?Z|sessions\\/\\d{4}-\\d{2}-\\d{2}\\.md)$`,
);
const COUNT_FIELDS = new Set([
  "seq",
  "revision",
  "round",
  "turns",
  "minute",
  "day",
  "undid",
  "line",
  "pending",
  "started",
  "startedAt",
  "window",
  "daysUntil",
  "regions",
  "places",
  "files",
  "joined",
  "routines",
  "skipped",
]);
const COUNTS = new Set(["counts"]);
/**
 * Maps whose keys and values come from the campaign: an entity's front-matter maps (facts,
 * counters, conditions, managed, secret) as any output carries them. Their entries are campaign
 * content, whatever their keys.
 */
export const CAMPAIGN_MAPS: ReadonlySet<string> = new Set([
  "facts",
  "counters",
  "conditions",
  "managed",
  "secret",
  "secrets",
  // a fight's damage tally, by counter
  "dealt",
  "taken",
]);
const isClock = (o: object | null) =>
  isRecord(o) &&
  typeof o.minute === "number" &&
  typeof o.text === "string" &&
  Object.keys(o).every((k) => k === "minute" || k === "text" || k === "day");

export type FieldKind = "fixed" | "bookkeeping" | "campaign";

/**
 * Which kind of field a string sits in (see the top of this section). `key` is the field's key
 * in Bardo's schema: null for an entry of a campaign map (or the top level), which is campaign.
 */
export function fieldKind(
  key: string | null,
  value: string,
  parent: object | null = null,
): FieldKind {
  if (key === null) return "campaign";
  if (FIXED_FIELDS.has(key)) return "fixed";
  if (BOOKKEEPING_FIELDS.has(key) && BARDO_SHAPE.test(value))
    return "bookkeeping";
  if (key === "text" && isClock(parent)) return "bookkeeping";
  return "campaign";
}

interface SchemaVisit {
  readonly string: (value: string, kind: FieldKind) => string;
  readonly number: (value: number, campaign: boolean) => unknown;
  readonly mapKey?: (key: string) => string;
}

function bySchema(value: unknown, visit: SchemaVisit): unknown {
  const walk = (
    v: unknown,
    k: string | null,
    parent: object | null,
    counts: boolean,
  ): unknown => {
    if (typeof v === "string") return visit.string(v, fieldKind(k, v, parent));
    if (typeof v === "number")
      return visit.number(
        v,
        !counts &&
          !(k !== null && (FIXED_FIELDS.has(k) || COUNT_FIELDS.has(k))),
      );
    if (Array.isArray(v)) return v.map((x) => walk(x, k, parent, counts));
    if (typeof v === "object" && v !== null) {
      const map = k !== null && CAMPAIGN_MAPS.has(k);
      return Object.fromEntries(
        Object.entries(v).map(([k2, x]) => [
          map && visit.mapKey ? visit.mapKey(k2) : k2,
          walk(x, map ? null : k2, map ? null : v, k !== null && COUNTS.has(k)),
        ]),
      );
    }
    return v;
  };
  return walk(value, null, null, false);
}

function redactBySchema(lens: Lens, value: unknown, numbers: boolean): unknown {
  if (lens.kind === "gm") return value;
  return bySchema(value, {
    string: (v, kind) =>
      kind === "fixed"
        ? v
        : lens.redact(v, { bookkeeping: kind === "bookkeeping" }),
    number: (v, campaign) => (numbers && campaign ? lens.redactValue(v) : v),
  });
}

/**
 * `value` with every non-empty string that is not a fixed field, and every key of a campaign
 * map, wrapped in `open` and `close`: so text rendered from it shows which parts came from the
 * data (boundary.ts). Empty strings stay empty, so a renderer's tests of them
 * do not change.
 */
export function markData(value: unknown, open: string, close: string): unknown {
  const wrap = (s: string) => (s === "" ? s : `${open}${s}${close}`);
  return bySchema(value, {
    string: (v, kind) => (kind === "fixed" ? v : wrap(v)),
    number: (v) => v,
    mapKey: wrap,
  });
}

/**
 * `value` with every string redacted by the output schema, and nothing else changed: for views
 * that hide what they know to be secret themselves (the scene sheet hides secret stats by key),
 * and for the text Bardo renders from data (boundary.ts).
 */
export function redactStrings<T>(lens: Lens, value: T): T {
  return redactBySchema(lens, value, false) as T;
}

/**
 * `value` as a player view may see it, the last safety net of the output boundary: strings
 * redacted by the output schema (fixed values never); a number is never hidden by its value
 * (issue #67). Object keys are the output's schema and stay as they are;
 * a key taken from the campaign (a band label, a fact key) is redacted where
 * it is made, with `redactKeys`. A boolean stays as it is (R7). The GM view is the identity. The
 * result is typed `unknown`.
 */
export function redactDeep(lens: Lens, value: unknown): unknown {
  return redactBySchema(lens, value, true);
}

/**
 * A record whose keys come from the campaign (band labels, fact or counter keys), with its keys
 * redacted: keys that redact alike are merged, numbers summed, the first value kept otherwise.
 */
export function redactKeys<V>(
  lens: Lens,
  record: Readonly<Record<string, V>>,
): Record<string, V> {
  if (lens.kind === "gm") return { ...record };
  const out: Record<string, V> = {};
  for (const [k, v] of Object.entries(record)) {
    const rk = lens.redact(k);
    if (!Object.hasOwn(out, rk)) out[rk] = v;
    else {
      const prev = out[rk];
      // V is the caller's own value type: two numbers sum to a number, which is a V only when
      // V includes number, as it does for the counters and band counts this is called with.
      if (typeof prev === "number" && typeof v === "number")
        out[rk] = (prev + v) as V;
    }
  }
  return out;
}
