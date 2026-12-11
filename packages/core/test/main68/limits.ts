// Frozen copy of the code at commit 278fe49, before #68, for the differential tests of issue #68: the old matching,
// verbatim but for import paths. Never change it to make a test pass.
import type { Warning } from "../../src/errors.ts";
import type { Limit } from "../../src/safety/limits.ts";
import { readAs, STOP } from "./recap.ts";

/** A word as the line check compares it: read through look-alikes, lower-cased, a plural's s off. */
const stem = (w: string) =>
  w.length > 4 && w.endsWith("es")
    ? w.slice(0, -2)
    : w.length > 3 && w.endsWith("s")
      ? w.slice(0, -1)
      : w;
const WORD = /\p{L}[\p{L}\p{N}]*/gu;
const wordsOf = (text: string) =>
  [...readAs(text).toLowerCase().matchAll(WORD)].map((m) => stem(m[0]));

/** The content words of a line, as the check compares them: no function word, none under 3 letters. */
export const lineWords = (l: Limit): readonly string[] => [
  ...new Set(wordsOf(l.text).filter((w) => w.length >= 3 && !STOP.has(w))),
];

/** One text check reads against the lines: a record, a recap, a thread, a clue or an entity's prose. */
export interface CheckedText {
  readonly what: string;
  readonly text: string;
  readonly path?: string;
}

/**
 * check's safety net: each text that holds a content word of a line, read through look-alike
 * letters and plurals. It is a net, never a guarantee: a line said in other words passes. It only
 * ever warns; no write is refused for it.
 */
export function lineWarnings(
  limits: readonly Limit[],
  texts: readonly CheckedText[],
): Warning[] {
  const lines = limits
    .filter((l) => l.kind === "line")
    .map((l) => ({ l, words: lineWords(l) }))
    .filter((x) => x.words.length > 0);
  if (lines.length === 0) return [];
  const out: Warning[] = [];
  for (const t of texts) {
    const has = new Set(wordsOf(t.text));
    for (const { l, words } of lines) {
      const hit = words.filter((w) => has.has(w));
      if (hit.length === 0) continue;
      out.push({
        code: "LINE_CROSSED",
        message: `${t.what} holds ${hit.map((w) => `“${w}”`).join(", ")}, a word of line ${l.id} (${l.text}). Read it again: a line never appears in the story.`,
        ...(t.path === undefined ? {} : { path: t.path }),
      });
    }
  }
  return out;
}
