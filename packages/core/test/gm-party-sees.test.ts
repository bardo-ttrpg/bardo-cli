// Issue #52: Lens.partySees, what a --gm view writes beside a name: the shown-as the party's own
// lens names an entity by, while no party character has learned the name; never in a player view.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { type Claim, nameStamp } from "../src/knowledge/knowledge.ts";
import { makeLens, type ViewSpec, withShownAs } from "../src/views/lens.ts";
import type { Entity } from "../src/world.ts";

const config = { ...defaultConfig("T"), party: ["wren", "tamsin"] };
const entities = (shownAs: boolean) =>
  new Map<string, Entity>(
    [
      '---\nbardo: character\nid: wren\nname: "Wren"\n---\n',
      '---\nbardo: character\nid: tamsin\nname: "Tamsin"\n---\n',
      `---\nbardo: npc\nid: pilgrim\nname: "Sister Ide"\n${shownAs ? 'shown_as: "a hooded pilgrim"\n' : ""}---\n`,
    ].map((t) => {
      const { header, body } = parseEntityFile(t);
      if (!header) throw new Error("no header");
      return [
        header.id,
        { path: `${header.kind}s/${header.id}.md`, header, body },
      ];
    }),
  );
const learned = (holder: string): Claim =>
  ({
    id: `c-${holder}`,
    holder,
    about: { kind: "name", id: "pilgrim" },
    mode: "observed",
    aware: true,
    state: "active",
    source: { kind: "event", ref: "ev-0" },
    sourceRevision: 1,
    at: 1,
    secret: false,
    named: nameStamp("Sister Ide"),
  }) as Claim;

const PLAYER: readonly ViewSpec[] = [
  { kind: "party" },
  { kind: "character", id: "wren" },
  { kind: "character", id: "tamsin" },
];
const GM: readonly ViewSpec[] = [
  { kind: "gm" },
  { kind: "character", id: "pilgrim", gm: true },
];

describe("Lens.partySees (issue #52)", () => {
  it("is the party's shown-as exactly while no party character learned the name, in a --gm view alone (property)", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.subarray(["wren", "tamsin"]),
        (shownAs, knowers) => {
          const world = {
            config,
            entities: entities(shownAs),
            claims: knowers.map(learned),
            partyClaims: knowers.map(learned),
          };
          const expected =
            shownAs && knowers.length === 0 ? "a hooded pilgrim" : undefined;
          for (const spec of GM)
            expect(makeLens(spec, world).partySees("pilgrim")).toBe(expected);
          for (const spec of PLAYER)
            expect(makeLens(spec, world).partySees("pilgrim")).toBeUndefined();
          // a GM view not given the party's knowledge annotates nothing
          expect(
            makeLens(
              { kind: "gm" },
              { ...world, partyClaims: undefined },
            ).partySees("pilgrim"),
          ).toBeUndefined();
          // the party's own characters, and an id that is no entity
          for (const id of ["wren", "tamsin", "nobody"])
            expect(
              makeLens({ kind: "gm" }, world).partySees(id),
            ).toBeUndefined();
        },
      ),
    );
  });
  it("writes it in one form beside the name", () => {
    expect(withShownAs("Sister Ide", "a hooded pilgrim")).toBe(
      "Sister Ide (the party sees: a hooded pilgrim)",
    );
    expect(withShownAs("Hollis", undefined)).toBe("Hollis");
  });
});
