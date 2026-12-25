import { describe, expect, it } from "vitest";
import { parseDiceLine } from "../src/log/events.ts";

const roll = (term: object) =>
  parseDiceLine(
    JSON.stringify({
      v: 1,
      type: "roll",
      id: "r1",
      seq: 1,
      ts: "2026-01-01T00:00:00.000Z",
      minute: 0,
      expr: "1d6",
      who: null,
      reason: null,
      check: null,
      terms: [term],
      total: 4,
    }),
  );

describe("a hand-damaged dice term", () => {
  it.each([
    { kind: "dice" },
    { kind: "stat" },
    { kind: "dice", dice: 4 },
    { kind: "dice", dice: [4], rerolledAt: 1 },
    { kind: "dice", dice: [4], explodedAt: {} },
  ])("is dropped: %j", (term) => {
    expect(roll(term)).toMatchObject({ terms: [] });
  });

  it("keeps a whole one", () => {
    const term = { kind: "dice", dice: [4] };
    expect(roll(term)).toMatchObject({ terms: [term] });
  });
});
