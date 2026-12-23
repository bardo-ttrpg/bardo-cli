// One id grammar (campaign/path.ts): every parser that takes an id agrees with the shared predicate.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIdShape, isValidId } from "../src/campaign/path.ts";
import { activityOf } from "../src/commands/downtime.ts";
import { checkRule } from "../src/commands/roll.ts";
import { parseBondKey } from "../src/playerView/bonds.ts";
import { parseSetWeather } from "../src/travel/skies.ts";
import { parseSlot } from "../src/world/routineText.ts";

const CORPUS = [
  "a",
  "oak-door",
  "x_9",
  "a".repeat(64),
  "a".repeat(65),
  "",
  "9lives",
  "-a",
  "_party",
  "Aa",
  "a b",
  "a.b",
  "con",
  "aux",
  "nul",
  "com1",
  "lpt9",
  "prn",
  "claude",
  "é",
];

const ids = fc.oneof(
  fc.constantFrom(...CORPUS),
  fc.stringMatching(/^[a-z0-9_ .-]{0,70}$/),
  fc.string({ maxLength: 8 }),
);

const world = { rule: () => null, recorded: new Set<string>() } as never;

/** Each parser, as the id it was given being taken (true) or refused as not an id (false). */
const shapeParsers: Record<string, (id: string) => boolean> = {
  checkRule: (id) =>
    !String((checkRule(id, world) as { message?: string }).message).includes(
      "is not a check name",
    ),
  activityOf: (id) =>
    !String(
      (activityOf(id, () => null) as { message?: string }).message,
    ).includes("is not an activity id"),
  parseSetWeather: (id) =>
    parseSetWeather({ kind: "rain", at: [id], from: 0, until: 5 }) !== null,
  parseBondKey: (id) => parseBondKey(`relationship.${id}`) !== null,
};

describe("the id grammar", () => {
  it("is named once: shape, and shape without a reserved name", () => {
    expect(CORPUS.filter(isIdShape)).toContain("con");
    expect(CORPUS.filter(isValidId)).not.toContain("con");
    expect(isIdShape("a".repeat(64))).toBe(true);
    expect(isIdShape("a".repeat(65))).toBe(false);
  });

  for (const [name, takes] of Object.entries(shapeParsers))
    it(`${name} takes the ids the shared shape takes`, () => {
      fc.assert(
        fc.property(ids, (id) => {
          // _party is a bond key's own word, not an id
          if (name === "parseBondKey" && id === "_party") return;
          expect(takes(id)).toBe(isIdShape(id));
        }),
      );
    });

  it("parseSlot takes the ids isValidId takes", () => {
    fc.assert(
      fc.property(
        ids.filter((id) => !/\s/.test(id)),
        (id) => {
          expect(parseSlot(`08:00-09:00 ${id}`) !== null).toBe(isValidId(id));
        },
      ),
    );
  });
});
