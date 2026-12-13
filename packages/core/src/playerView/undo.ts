import type { SeenEvent } from "../sight/sight.ts";

/** Whether the view saw event `seq` (a line of it): what a refusal may name of it. */
export const seesEvent = (log: readonly SeenEvent[]) => {
  const seen = new Set(
    log.flatMap((s) => (s.sight.line === null ? [] : [s.seq])),
  );
  return (seq: number) => seen.has(seq);
};
