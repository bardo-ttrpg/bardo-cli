// Frozen copy of the code at commit 278fe49, before #68, for the differential tests of issue #68:
// the old matching, verbatim but for import paths. Never change it to make a test pass.

import type { Lens } from "./lens.ts";
import { skeleton } from "./skeleton.ts";

/** How many words in a row a recap must copy from GM prose for the run to count. */
export const RUN_WORDS = 4;

const WORD = /\p{L}[\p{L}\p{N}]*|\p{N}+/gu;
/**
 * English function words: articles, pronouns, prepositions, conjunctions, auxiliaries and the
 * like, which carry no content whatever the GM's notes say, and the pieces contractions and
 * possessives leave (bell's: bell, s). Every other word is a content word. A short list, not a
 * dictionary: where a word comes from does the rest.
 */
export const STOP: ReadonlySet<string> = new Set(
  `a an the this that these those some any each every no not nor none all both either neither
  and or but so yet if then than because though although while whereas unless until as
  of in on at by for with from to into onto upon over under above below about against
  among between through during before after since without within along across around
  behind beyond near off out up down via per
  i me my mine myself we us our ours ourselves you your yours yourself yourselves
  he him his himself she her hers herself it its itself they them their theirs themselves
  who whom whose which what whatever whoever where when why how there here
  is are was were be been being am do does did doing done have has had having
  will would shall should can could may might must ought
  yes also too very just only even such own same other another
  s t d ll re ve m o`
    .split(/\s+/)
    .filter(Boolean),
);

/**
 * Latin letters' look-alikes from other scripts (Cyrillic, Greek) that the leak check reads as
 * the letter they look like, besides those skeleton folds. Only ever used to widen what counts.
 */
const LOOKALIKE: Readonly<Record<string, string>> = {
  а: "a",
  в: "b",
  е: "e",
  ё: "e",
  к: "k",
  м: "m",
  н: "h",
  о: "o",
  р: "p",
  с: "c",
  т: "t",
  у: "y",
  х: "x",
  і: "i",
  ї: "i",
  ј: "j",
  ѕ: "s",
  ԁ: "d",
  ӏ: "l",
  ɡ: "g",
  ο: "o",
  α: "a",
  ε: "e",
  ι: "i",
  κ: "k",
  ν: "v",
  ρ: "p",
  τ: "t",
  υ: "u",
  χ: "x",
};
const foldScripts = (text: string) => {
  let out = "";
  for (const ch of text) {
    const low = ch.toLowerCase();
    const f = LOOKALIKE[low];
    out += f === undefined ? ch : ch === low ? f : f.toUpperCase();
  }
  return out;
};
/** `text` as a reader who cannot tell look-alike letters apart reads it. */
export const readAs = (text: string) => foldScripts(skeleton(text));

/** The sentences of `text`, each as its words, read through look-alikes and lower-cased. */
const sentences = (text: string): string[][] =>
  readAs(text)
    .toLowerCase()
    .split(/[.!?;:\n]+/)
    .map((s) => [...s.matchAll(WORD)].map((m) => m[0]))
    .filter((s) => s.length > 0);

/** A content word: one with a letter that is not a function word. */
const isContent = (w: string) => /\p{L}/u.test(w) && !STOP.has(w);
const runsOf = (words: readonly string[]) =>
  words
    .slice(0, Math.max(0, words.length - RUN_WORDS + 1))
    .map((_, i) => words.slice(i, i + RUN_WORDS));

/** What the check reads: the GM's texts by how they count, and the texts the party may see. */
export interface RecapSources {
  /**
   * What counts whole wherever it appears: GM fact values, and the names and aliases of the
   * entities the party has not met.
   */
  readonly terms: readonly string[];
  /** The names and aliases of the entities the party has not met: each counts whole. */
  readonly unmet?: readonly string[];
  /** GM-only prose: it counts through the runs of RUN_WORDS words a recap copies from it. */
  readonly prose: readonly string[];
  /** What the party may see: no word these hold is a GM word. */
  readonly party: readonly string[];
}

/** What a player-facing text gives away. */
export interface RecapLeak {
  /** The runs and values only the GM's texts hold, as the check read them. */
  readonly words: readonly string[];
  /** The names it gives of entities the party has not met. */
  readonly unmet: readonly string[];
  /** Whether it names a secret value or a name the party has not learned. */
  readonly hidden: boolean;
}

/**
 * The checker of player-facing texts against `sources`, through the party lens (none: secret
 * values and hidden names count only as `terms` do).
 */
export function recapChecker(
  sources: RecapSources,
  lens: Lens | null,
): (text: string) => RecapLeak | null {
  const partyWords = new Set<string>();
  for (const t of sources.party)
    for (const s of sentences(t)) for (const w of s) partyWords.add(w);
  const gmWord = (w: string) => isContent(w) && !partyWords.has(w);
  const runs = new Set<string>();
  for (const t of sources.prose)
    for (const s of sentences(t))
      for (const r of runsOf(s)) if (r.some(gmWord)) runs.add(r.join(" "));
  const whole = (list: readonly string[]) => [
    ...new Set(
      list
        .map((t) => sentences(t).flat())
        .filter((ws) => ws.some(gmWord))
        .map((ws) => ws.join(" ")),
    ),
  ];
  const terms = whole(sources.terms);
  const unmet = whole(sources.unmet ?? []);
  return (text) => {
    const found = new Set<string>();
    const said = sentences(text);
    for (const s of said)
      for (const r of runsOf(s)) {
        const key = r.join(" ");
        if (runs.has(key)) found.add(key);
      }
    const flat = ` ${said.map((s) => s.join(" ")).join(" ")} `;
    for (const t of terms) if (flat.includes(` ${t} `)) found.add(t);
    const named = unmet.filter((t) => flat.includes(` ${t} `));
    const folded = readAs(text);
    const hidden =
      lens !== null &&
      // the lens hides it: as [hidden], or behind a shown_as
      [text, folded].some((t) => lens.redact(t) !== t);
    return found.size === 0 && named.length === 0 && !hidden
      ? null
      : { words: [...found].sort(), unmet: named.sort(), hidden };
  };
}
