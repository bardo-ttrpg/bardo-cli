import type { SeenEvent } from "../sight/sight.ts";

/**
 * A player view numbers the events it perceives 1, 2, 3... in log order (their place in its
 * sight log), so an event hidden from it never shifts a number (#96); the GM view keeps the
 * global numbers.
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
