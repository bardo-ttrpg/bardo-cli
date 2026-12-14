import { describe, expect, it } from "vitest";
import {
  droppedProtections,
  type Entity,
  parseEntityFile,
} from "../src/index.ts";

const text = (lines: string[]) => `---\n${lines.join("\n")}\n---\n\nBody.\n`;
const entity = (lines: string[]): Entity => {
  const { header, body } = parseEntityFile(text(lines));
  if (!header) throw new Error("no header");
  return { path: "npcs/hollis.md", header, body };
};
const party = new Map([
  [
    "hollis",
    entity([
      "bardo: npc",
      "id: hollis",
      'name: "Hollis"',
      'aliases: ["Innkeeper"]',
    ]),
  ],
]);
const copy = (lines: string[]) => [
  { path: "npcs/hollis-copy.md", text: text(lines) },
];

describe("droppedProtections", () => {
  it("hides a copy's name behind its shown_as, and its secret values, under an id that is no entity's", () => {
    const [p, ...rest] = droppedProtections(
      copy([
        "bardo: npc",
        "id: hollis",
        'name: "Hollis Copyname"',
        'shown_as: "the Stranger"',
        'aliases: ["Holly"]',
        "secret:",
        '  owes: "forty crowns"',
      ]),
      party,
    );
    expect(rest).toEqual([]);
    expect(p?.id).not.toBe("hollis");
    expect(p?.names).toEqual(["Hollis Copyname", "Holly"]);
    expect(p?.shownAs).toBe("the Stranger");
    expect(p?.secrets).toEqual(["forty crowns"]);
  });

  it("gives each copy an id of its own", () => {
    const one = copy([
      "bardo: npc",
      "id: hollis",
      "secret:",
      '  a: "forty crowns"',
    ]);
    const two = copy([
      "bardo: npc",
      "id: hollis",
      "secret:",
      '  a: "fifty crowns"',
    ]);
    const ids = droppedProtections([...one, ...two], party).map((p) => p.id);
    expect(new Set(ids).size).toBe(2);
  });

  it("does not hide a name or alias the party's own entity bears, in any case", () => {
    const [p] = droppedProtections(
      copy([
        "bardo: npc",
        "id: hollis",
        'name: "HOLLIS"',
        'shown_as: "the Stranger"',
        'aliases: ["innkeeper", "Holly"]',
        "secret:",
        '  owes: "forty crowns"',
      ]),
      party,
    );
    expect(p?.names).toEqual(["Holly"]);
    expect(p?.shownAs).toBe("the Stranger");
  });

  it("keeps the secrets, and no shown_as, when every name is the party's", () => {
    const [p] = droppedProtections(
      copy([
        "bardo: npc",
        "id: hollis",
        'name: "Hollis"',
        'shown_as: "the Stranger"',
        "secret:",
        '  owes: "forty crowns"',
      ]),
      party,
    );
    expect(p?.names).toEqual([]);
    expect(p?.shownAs).toBeUndefined();
    expect(p?.secrets).toEqual(["forty crowns"]);
  });

  it("hides nothing of a copy that hides nothing", () => {
    expect(
      droppedProtections(
        copy(["bardo: npc", "id: hollis", 'name: "Hollis Copyname"']),
        party,
      ),
    ).toEqual([]);
    expect(
      droppedProtections(
        copy([
          "bardo: npc",
          "id: hollis",
          'name: "Hollis"',
          'shown_as: "the Stranger"',
        ]),
        party,
      ),
    ).toEqual([]);
  });

  it("hides what a copy that does not read still says to hide, under no entity's id", () => {
    const ps = droppedProtections(
      copy([
        "bardo: npc",
        "id: hollis",
        'name: "Hollis Copyname"',
        'shown_as: "the Stranger"',
        "at: [broken",
        "secret:",
        '  owes: "forty crowns"',
      ]),
      party,
    );
    expect(ps).toHaveLength(1);
    expect(ps[0]?.id).not.toBe("hollis");
    expect(ps[0]?.secrets).toEqual(["forty crowns"]);
  });
});
