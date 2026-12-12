import type fc from "fast-check";

export type Bounds = Omit<fc.Parameters<unknown>, "examples">;

/**
 * The parameters of one part's fc.assert. A play takes a minute on a CI runner, so a failing play
 * shrinks for hours and the part dies of its test timeout with no seed (CI runs 48875359271,
 * 48787831124, 48900832015). endOnFailure reports the first failing play at once, with its seed
 * and path; the time limit fails a play that hangs, with the seed, `settleMs` before the timeout.
 */
export const bounded = (
  numRuns: number,
  timeoutMs: number,
  settleMs = 30_000,
): Bounds => ({
  numRuns,
  endOnFailure: true,
  interruptAfterTimeLimit: Math.max(timeoutMs - settleMs, timeoutMs / 2),
  markInterruptAsFailure: true,
});
