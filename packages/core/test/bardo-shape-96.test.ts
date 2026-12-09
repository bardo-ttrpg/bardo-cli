// #96: the shape of an id Bardo makes (BARDO_SHAPE) lets an id field skip redaction, so it must
// not match an ordinary word: a made id's tail is a number or exactly twelve hex digits.
import { describe, expect, it } from "vitest";
import { BARDO_SHAPE } from "../src/views/lens.ts";

describe("BARDO_SHAPE", () => {
  it("matches the ids Bardo makes, old and new", () => {
    for (const id of [
      "th5",
      "cl7",
      "q3",
      "q0",
      "th5-2",
      "thd69b14925520",
      "cl0f4049c70a22",
      "q9df0d1e45430",
      "ev-12",
      "r-4-w2",
      "k_0beef0405519d8d58e1f528d",
    ])
      expect(BARDO_SHAPE.test(id), id).toBe(true);
  });
  it("matches no ordinary word that starts like one", () => {
    for (const word of [
      "the",
      "thee",
      "then",
      "clad",
      "clef",
      "cleaded",
      "qa",
      "qadded",
      "thabcdef",
      "th0123456789abc",
      "th0123456789a",
    ])
      expect(BARDO_SHAPE.test(word), word).toBe(false);
  });
});
