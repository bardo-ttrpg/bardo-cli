import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { logOverflows } from "../src/store.ts";

const line = fc.string({ maxLength: 40 });

describe("logOverflows (#209)", () => {
  it("never lets a commit take a log past its cap, and leaves undo and repair room (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5000 }),
        fc.array(line, { maxLength: 6 }),
        fc.integer({ min: 64, max: 6000 }),
        fc.constantFrom("roll", "record", "undo", "repair"),
        (size, added, cap, command) => {
          const bytes = added.reduce((n, l) => n + Buffer.byteLength(l) + 1, 0);
          if (added.length > 0 && !logOverflows(size, added, cap, command))
            expect(size + bytes).toBeLessThanOrEqual(cap);
          if (added.length > 0 && size + bytes > cap)
            expect(logOverflows(size, added, cap, command)).toBe(true);
          if (
            command !== "undo" &&
            command !== "repair" &&
            added.length > 0 &&
            size + bytes > cap - Math.floor(cap / 64)
          )
            expect(logOverflows(size, added, cap, command)).toBe(true);
        },
      ),
    );
  });

  it("asks nothing of a commit that appends nothing", () => {
    expect(logOverflows(10_000, [], 100, "roll")).toBe(false);
  });

  it("lets undo use the room the others leave", () => {
    expect(logOverflows(90, ["x".repeat(9)], 100, "roll")).toBe(true);
    expect(logOverflows(90, ["x".repeat(9)], 100, "undo")).toBe(false);
  });
});
