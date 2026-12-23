import * as fc from "fast-check";

export type Bounds = Omit<fc.Parameters<unknown>, "examples">;

/**
 * The parameters of one part's fc.assert. A play takes a minute on a CI runner, so a failing play
 * shrinks for hours and the part dies of its test timeout with no seed (CI runs 48875359271,
 * 48787831124, 48900832015). endOnFailure reports the first failing play at once, with its seed
 * and path. The time limit fails a play that hangs, `settleMs` before the timeout, with the seed
 * but no path (fast-check gives none for an interrupt), so the input of the play it was in is
 * written to stderr.
 */
export const bounded = (
  numRuns: number,
  timeoutMs: number,
  settleMs = 30_000,
): Bounds => {
  let current: unknown;
  return {
    numRuns,
    endOnFailure: true,
    plugins: [
      () => ({
        decorateRun: (nestedRun) => (value, context) => {
          current = value;
          return nestedRun(value, context);
        },
        onAllRunsComplete: (details) => {
          if (details.interrupted)
            process.stderr.write(
              `play interrupted at its input: ${JSON.stringify(current)}\n`,
            );
        },
      }),
      fc.interruptAfterTimeLimit(
        Math.max(timeoutMs - settleMs, timeoutMs / 2),
        { failOnInterrupt: true },
      ),
    ],
  };
};
