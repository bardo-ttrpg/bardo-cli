import type { SeenEvent } from "../sight/sight.ts";

/**
 * A player view numbers the events it lists 1, 2, 3... in log order (their place in `log`: the
 * part of its sight log it saw a line of), so an event hidden from it never shifts a number
 * (#96); the GM view keeps the global numbers.
 */
export function viewNumbers(log: readonly SeenEvent[]): {
  readonly toView: (seq: number) => number | null;
  readonly toSeq: (n: number) => number | null;
} {
  const bySeq = new Map<number, number>();
  const byPlace = new Map<number, number>();
  let place = 0;
  for (const event of log) {
    // a sight log holds each event once; should one repeat, its first place stands
    if (bySeq.has(event.seq)) continue;
    place += 1;
    bySeq.set(event.seq, place);
    byPlace.set(place, event.seq);
  }
  return {
    toView: (seq) => bySeq.get(seq) ?? null,
    toSeq: (n) => byPlace.get(n) ?? null,
  };
}

/**
 * The number a view prints for an event (#96): its place among the events it saw a line of
 * (an open roll's dice, news an event brought, or an old event that parts rolls have none), or
 * the campaign's own for the GM's look at one character's view (--gm --as), as the GM's views
 * do. The one place history, brief, search and thing take their numbers from.
 */
export const printedNumber = (
  log: readonly SeenEvent[],
  view: "party" | "character" | "gm",
): ((seq: number) => number) => {
  if (view === "gm") return (seq) => seq;
  const nums = viewNumbers(log.filter((s) => s.sight.line !== null));
  return (seq) => nums.toView(seq) ?? 0;
};

/**
 * The line a view reads of an event (#96): an undo's line names the event it took back as stored,
 * by the campaign's number, so a player view reads it by its own (the GM's look keeps the
 * campaign's). Null when the view saw no line.
 */
export const printedLine = (
  log: readonly SeenEvent[],
  view: "party" | "character" | "gm",
): ((s: SeenEvent) => string | null) => {
  const num = printedNumber(log, view);
  return ({ sight }) => {
    const { line, undoes } = sight;
    const stored = undoes === undefined ? null : `Undid event ${undoes}: `;
    return view === "gm" || line === null || stored === null
      ? line
      : line.startsWith(stored)
        ? `Undid event ${num(undoes ?? 0)}: ${line.slice(stored.length)}`
        : line;
  };
};
