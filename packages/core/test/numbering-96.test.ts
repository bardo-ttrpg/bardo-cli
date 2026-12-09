// #96: a player view numbers only the events it perceives.

import { type SeenEvent, viewNumbers } from "@bardo/core";
import { describe, expect, it } from "vitest";

/** A SeenEvent built by hand: a record's line, no names or rolls, at the given seq. */
const seen = (seq: number): SeenEvent => ({
  seq,
  id: `ev-${seq}`,
  ts: "0",
  minute: 0,
  sight: { command: "record", line: `line ${seq}`, names: [], rolls: [] },
});

describe("player view numbers its own events (issue #96)", () => {
  it("numbers the events it perceives by their place in the sight log", () => {
    const nums = viewNumbers([seen(3), seen(7), seen(8)]);
    expect(nums.toView(3)).toBe(1);
    expect(nums.toView(7)).toBe(2);
    expect(nums.toView(8)).toBe(3);
    // a hidden event (seq 5) the view never perceived: no number
    expect(nums.toView(5)).toBe(null);
    expect(nums.toSeq(2)).toBe(7);
    expect(nums.toSeq(0)).toBe(null);
    expect(nums.toSeq(4)).toBe(null);
    expect(nums.toSeq(1.5)).toBe(null);
  });
  it("two logs differing only in hidden events give the same view numbers", () => {
    // the same three perceived events, but a hidden seq between them in each log
    const a = viewNumbers([seen(1), seen(2), seen(3)]);
    const b = viewNumbers([seen(1), seen(3), seen(5)]);
    expect(a.toView(1)).toBe(1);
    expect(a.toView(2)).toBe(2);
    expect(a.toView(3)).toBe(3);
    expect(b.toView(1)).toBe(1);
    expect(b.toView(3)).toBe(2);
    expect(b.toView(5)).toBe(3);
    // the hidden seqs (2, 4) are no part of either view's numbers
    expect(b.toView(2)).toBe(null);
    expect(b.toView(4)).toBe(null);
  });
  it("an event that repeats keeps its first place, so the numbers still map both ways", () => {
    const nums = viewNumbers([seen(3), seen(3), seen(5)]);
    expect(nums.toView(3)).toBe(1);
    expect(nums.toSeq(1)).toBe(3);
    expect(nums.toView(5)).toBe(2);
    expect(nums.toSeq(2)).toBe(5);
  });
  it("an empty log numbers nothing", () => {
    const nums = viewNumbers([]);
    expect(nums.toView(1)).toBe(null);
    expect(nums.toSeq(1)).toBe(null);
  });
});
