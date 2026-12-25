import { gmOnlyProse } from "../secrets.ts";
import { foldLatin } from "../skeleton.ts";
import type { Entity } from "../world.ts";
import {
  hasWord,
  type Lens,
  nameWords,
  secretToken,
  stripControl,
} from "./lens.ts";

/** What a draft says that the party may not hear. */
export type VetCode = "HIDDEN_NAME" | "SECRET_VALUE" | "GM_ONLY_TEXT";

export interface VetFinding {
  readonly code: VetCode;
  /** The words of the draft, or for GM-only text the sentence of the entity it repeats. */
  readonly found: string;
  /** What to say instead (a hidden name's shown-as); absent where nothing may be said. */
  readonly use?: string;
  readonly id: string;
}

/** Words that must meet in a row before a draft counts as repeating a GM-only sentence. */
export const GM_TEXT_RUN = 6;
/** A GM-only sentence of fewer words than this is too short to tell from ordinary speech. */
export const GM_TEXT_MIN = 4;

const wordsOf = (text: string) =>
  foldLatin(stripControl(text))
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

const sentencesOf = (text: string) =>
  // a blank line, a list item or a heading starts anew
  text.split(/(?<=[.!?。！？])\s+|\n\s*\n|\n(?=\s*(?:[-*+#>|]|\d+[.)]))/u);

/** Whether `draft` holds a run of `n` of `sentence`'s words, in order and in a row. */
function repeats(draft: readonly string[], sentence: readonly string[]) {
  const n = Math.min(sentence.length, GM_TEXT_RUN);
  const seen = new Set<string>();
  for (let i = 0; i + n <= draft.length; i++)
    seen.add(draft.slice(i, i + n).join(" "));
  for (let i = 0; i + n <= sentence.length; i++)
    if (seen.has(sentence.slice(i, i + n).join(" "))) return true;
  return false;
}

/**
 * What a draft narration says that the party's own lens would scrub from a view, or that is the
 * GM's own text: a hidden name or alias (with the shown_as to say instead), a secret value the
 * party has not learned, a sentence of an entity's GM-only text. Names and values are matched as
 * the views match them (whole words, through the same fold) and count only where the lens still
 * hides them, so a learned name passes.
 */
export function vetNarration(
  draft: string,
  lens: Lens,
  entities: ReadonlyMap<string, Entity>,
): VetFinding[] {
  const out: VetFinding[] = [];
  const hidden = (term: string) => lens.redact(term) !== term;
  // a word of a name the shown-as holds ("sister" of "a sister of the grey order") is kept by the
  // views, so a term counts only in a clause of the draft that the lens itself changes
  const clauses = draft.split(/[.,;:!?\n]+/u);
  const said = (term: string) =>
    hasWord(draft, term) &&
    hidden(term) &&
    // a term with its own punctuation lies in no one clause
    (/[.,;:!?\n]/u.test(term) ||
      clauses.some((c) => hasWord(c, term) && lens.redact(c) !== c));
  const drafted = wordsOf(draft);
  for (const [id, e] of entities) {
    const h = e.header;
    if (h.shownAs !== undefined && !lens.knows(id)) {
      const names = [h.name, ...(h.aliases ?? [])];
      const reported: string[] = [];
      // a name whole first, then its words: a word of a name already reported adds nothing
      for (const term of [...names, ...names.flatMap(nameWords)]) {
        if (reported.some((r) => hasWord(r, term)) || !said(term)) continue;
        reported.push(term);
        out.push({ code: "HIDDEN_NAME", found: term, use: h.shownAs, id });
      }
    }
    for (const value of Object.values(h.secret)) {
      const token = secretToken(value);
      if (token !== null && said(token))
        out.push({ code: "SECRET_VALUE", found: token, id });
    }
    const copied = (sentence: string) => {
      const words = wordsOf(sentence);
      return words.length >= GM_TEXT_MIN && repeats(drafted, words);
    };
    // each line as written; a sentence hard-wrapped over lines also as one
    for (const sentence of sentencesOf(gmOnlyProse(e.body))) {
      const lines = sentence.split("\n").map((l) => l.trim());
      let found = lines.filter(copied);
      const whole = lines.join(" ").trim();
      if (found.length === 0 && lines.length > 1 && copied(whole))
        found = [whole];
      for (const f of found) out.push({ code: "GM_ONLY_TEXT", found: f, id });
    }
  }
  return out;
}
