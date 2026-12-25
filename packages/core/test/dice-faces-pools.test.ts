// roll --faces (the player's own dice) and pools sized by a stat ({agi}d6).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  canonicalExpr,
  exprRange,
  parseExpr,
  rollExpr,
  sizeExpr,
  statNames,
} from "../src/dice/expr.ts";
import type { Rng } from "../src/rng.ts";
import { parseBand } from "../src/rules/bands.ts";

const expr = (t: string) => {
  const r = parseExpr(t);
  if (!r.ok) throw new Error(`${t}: ${r.code}`);
  return r.expr;
};
const fives: Rng = { int: () => 4 };

import { naturalIssue } from "../src/rules/rule.ts";

describe("a pool sized by a stat", () => {
  it("rolls as many dice as the stat says, and keeps its notation", () => {
    const e = expr("{agi}d6>=5+1");
    expect(canonicalExpr(e)).toBe("{agi}d6>=5+1");
    expect(statNames(e)).toEqual(["agi"]);
    expect(exprRange(e)).toBeNull();
    const r = rollExpr(fives, e, { agi: 3 });
    expect(r.expr).toBe("{agi}d6>=5+1");
    expect(r.total).toBe(4);
    expect(r.terms[0]).toMatchObject({
      notation: "{agi}d6>=5",
      dice: [5, 5, 5],
    });
  });
  it("is sized only within the dice limits", () => {
    fc.assert(
      fc.property(fc.integer({ min: -200, max: 200 }), (n) => {
        expect(sizeExpr(expr("{a}d6"), { a: n }) !== null).toBe(
          n >= 1 && n <= 50,
        );
      }),
    );
    expect(sizeExpr(expr("{a}d6kh3"), { a: 2 })).toBeNull();
    expect(sizeExpr(expr("{a}d6+{a}d6+{a}d6"), { a: 40 })).toBeNull();
  });
});

describe('"N-" bands', () => {
  it("cannot carry natural faces: the number of dice varies", () => {
    const parsed = parseExpr("{agi}d6");
    if (!parsed.ok) throw new Error("bad");
    expect(
      naturalIssue(parsed.expr, [{ min: 1, max: 6, label: "hit" }], {
        top: 6,
        bottom: null,
      }),
    ).toContain("not a pool");
  });

  it('reads "6-" as 6 or less, as "-6" does', () => {
    expect(parseBand("6-:miss")).toEqual(parseBand("-6:miss"));
    expect(parseBand("6-:miss")).toEqual({ min: null, max: 6, label: "miss" });
  });
});
