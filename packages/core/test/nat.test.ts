// One non-negative-integer guard for values, one parser for text (guards.ts).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isNat, parseNat } from "../src/guards.ts";

describe("isNat", () => {
  it("takes the safe integers from 0 up to max, and nothing else (property)", () => {
    fc.assert(
      fc.property(fc.anything(), fc.nat(1000), (x, max) => {
        const want =
          typeof x === "number" &&
          Number.isSafeInteger(x) &&
          x >= 0 &&
          x <= max;
        expect(isNat(x, max)).toBe(want);
      }),
    );
    expect(isNat(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(isNat(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
    expect(isNat(-1)).toBe(false);
    expect(isNat("1")).toBe(false);
  });
});

describe("parseNat", () => {
  it("reads up to 15 digits and nothing else (property)", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(parseNat(s)).toBe(/^\d{1,15}$/.test(s) ? Number(s) : null);
      }),
    );
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999_999_999_999_999 }), (n) => {
        expect(parseNat(String(n))).toBe(n);
      }),
    );
    expect(parseNat(undefined)).toBeNull();
    expect(parseNat("1".repeat(16))).toBeNull();
    expect(parseNat("-1")).toBeNull();
    expect(parseNat("1.5")).toBeNull();
  });
});
