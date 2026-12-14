import { describe, expect, it } from "vitest";
import { isPerson, isPersonKind } from "../src/entity/entityFile.ts";

const KINDS = ["character", "npc", "faction", "place", "thing"] as const;

describe("isPerson", () => {
  it("is a character or an NPC, and nothing missing", () => {
    for (const kind of KINDS) {
      const yes = kind === "character" || kind === "npc";
      expect(isPersonKind(kind)).toBe(yes);
      expect(isPerson({ header: { kind } })).toBe(yes);
    }
    expect(isPerson(undefined)).toBe(false);
  });
});
