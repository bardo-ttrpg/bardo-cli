// A noninterference part that fails must report its seed and play within its test timeout, not
// shrink until Vitest cuts it off with nothing to replay (CI runs 48875359271, 48787831124 and
// 48900832015).
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { bounded } from "./noninterference/bounded.ts";

const slowPlay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("bounded fc.assert", () => {
  it("reports the first failing play with its seed, without shrinking it", async () => {
    let plays = 0;
    const property = fc.asyncProperty(fc.nat(), async (n) => {
      plays++;
      await slowPlay(20);
      return n < 0;
    });
    await expect(
      fc.assert(property, { ...bounded(100, 60_000), seed: 42 }),
    ).rejects.toThrow(/Property failed after 1 tests\n\{ seed: 42,/);
    expect(plays).toBe(1);
  });
  it("fails a play that hangs, with the seed and its input, before the test's own timeout", async () => {
    const write = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);
    const property = fc.asyncProperty(
      fc.constant("the play"),
      () => new Promise<boolean>(() => {}),
    );
    try {
      await expect(
        fc.assert(property, { ...bounded(10, 1_500, 1_000), seed: 7 }),
      ).rejects.toThrow(/seed: 7/);
      expect(write).toHaveBeenCalledWith(
        'play interrupted at its input: ["the play"]\n',
      );
    } finally {
      write.mockRestore();
    }
  });
});
