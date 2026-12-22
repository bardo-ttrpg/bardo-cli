// Issue #52: Lens.partyName, what a --gm view writes beside a name: the shown-as the party's own
// lens names an entity by, while no party character has learned the name; never in a player view.
import * as fc from "fast-check";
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

describe("Lens.partyName (issue #52)", () => {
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
            expect(makeLens(spec, world).partyName("pilgrim")).toBe(expected);
          for (const spec of PLAYER)
            expect(makeLens(spec, world).partyName("pilgrim")).toBeUndefined();
          // a --gm --as view of a party character names the pilgrim as the party does: by her
          // shown-as until one of them learns her name, which the party then knows
          expect(
            makeLens(
              { kind: "character", id: "wren", gm: true },
              world,
            ).partyName("pilgrim"),
          ).toBeUndefined();
          // a GM view not given the party's knowledge annotates nothing
          const { partyClaims: _, ...unread } = world;
          expect(
            makeLens({ kind: "gm" }, unread).partyName("pilgrim"),
          ).toBeUndefined();
          // the party's own characters, and an id that is no entity
          for (const id of ["wren", "tamsin", "nobody"])
            expect(
              makeLens({ kind: "gm" }, world).partyName(id),
            ).toBeUndefined();
        },
      ),
    );
  });
  it("the GM lens names the entity by it, id kept, until the party learns the name (property)", () => {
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
          const hidden = shownAs && knowers.length === 0;
          const shown = makeLens({ kind: "gm" }, world).display("pilgrim");
          expect(shown).toEqual({
            id: "pilgrim",
            name: hidden ? "a hooded pilgrim" : "Sister Ide",
          });
          // an entity that is no one's, and one with no shown-as, read as they always did
          expect(makeLens({ kind: "gm" }, world).display("nobody")).toEqual({
            id: "nobody",
            name: "nobody",
          });
          expect(makeLens({ kind: "gm" }, world).display("wren").name).toBe(
            "Wren",
          );
        },
      ),
    );
  });
  it("the GM lens names an entity that is gone by the shown-as it had", () => {
    const world = {
      config,
      entities: entities(false),
      claims: [],
      partyClaims: [],
    };
    const gm = makeLens({ kind: "gm" }, world);
    expect(
      gm.display("undone", { name: "Marcus Vale", shownAs: "a veiled guest" }),
    ).toEqual({ id: "undone", name: "a veiled guest" });
    expect(gm.display("undone", { name: "Marcus Vale" }).name).toBe(
      "Marcus Vale",
    );
    const retired = makeLens(
      { kind: "gm" },
      {
        ...world,
        retired: [
          {
            id: "undone",
            names: ["Marcus Vale"],
            secrets: [],
            shownAs: "a veiled guest",
          },
        ],
      },
    );
    expect(retired.display("undone").name).toBe("a veiled guest");
  });
  it("a gone entity reads as the shown-as it had unless the party learned its name before it went", () => {
    const retired = [
      {
        id: "pilgrim",
        names: ["Sister Ide"],
        secrets: [],
        shownAs: "a hooded pilgrim",
      },
    ];
    const gone = new Map(
      [...entities(true)].filter(([id]) => id !== "pilgrim"),
    );
    const view = (claims: readonly Claim[]) =>
      makeLens(
        { kind: "gm" },
        { config, entities: gone, claims, partyClaims: claims, retired },
      ).display("pilgrim", { name: "Sister Ide", shownAs: "a hooded pilgrim" });
    expect(view([])).toEqual({ id: "pilgrim", name: "a hooded pilgrim" });
    expect(view([learned("wren")])).toEqual({
      id: "pilgrim",
      name: "Sister Ide",
    });
  });
  it("a --gm --as view names every other entity as the party does, and the one asked for by its name", () => {
    const world = {
      config,
      entities: entities(true),
      claims: [learned("pilgrim")],
      partyClaims: [] as Claim[],
    };
    const lens = (id: string) =>
      makeLens({ kind: "character", id, gm: true }, world);
    expect(lens("hollis-not-here").display("pilgrim").name).toBe(
      "a hooded pilgrim",
    );
    expect(lens("pilgrim").display("pilgrim").name).toBe("Sister Ide");
  });
  it("writes it in one form beside the name", () => {
    expect(withShownAs("Sister Ide", "a hooded pilgrim")).toBe(
      "a hooded pilgrim (GM only, real name: Sister Ide)",
    );
    expect(withShownAs("Hollis", undefined)).toBe("Hollis");
  });
});
