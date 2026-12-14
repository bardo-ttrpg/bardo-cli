// check's player report: a reference from a file the party knows to an id it does not know is no
// error, whether the target is absent, unread or a sound hidden file (nothing is read from a hidden
// header); the GM's report keeps the real errors.
import { describe, expect, it } from "vitest";
import { checkCampaign } from "../src/commands/check.ts";
import { sha256Hex } from "../src/hash.ts";
import { type DiceLine, type EventLine, parseLog } from "../src/log/events.ts";

const file = (path: string, text: string) => ({
  path,
  text,
  hash: sha256Hex(text),
});
const ODA = '---\nbardo: character\nid: oda\nname: "Oda"\nat: road\n---\n';
const ROAD = '---\nbardo: place\nid: road\nname: "Road"\n---\n';
const thing = (id: string, at: string, extra = "") =>
  `---\nbardo: thing\nid: ${id}\nname: "${id}"\nat: ${at}\n${extra}---\n`;
const npc = (at: string) =>
  `---\nbardo: npc\nid: brannoc\nname: "Brannoc"\nat: ${at}\n---\n`;

const report = (
  gm: boolean,
  known: ReadonlySet<string>,
  files: readonly ReturnType<typeof file>[],
) =>
  checkCampaign({
    gm,
    configText: JSON.stringify({
      bardo: 1,
      name: "T",
      party: ["oda"],
      dice: null,
      style: { tone: null, narration: null },
    }),
    files: [
      file("characters/oda.md", ODA),
      file("places/road.md", ROAD),
      ...files,
    ],
    events: parseLog<EventLine>("", (l) => JSON.parse(l) as EventLine),
    dice: parseLog<DiceLine>("", () => null),
    ...(gm ? {} : { partyKnown: known }),
  });
const codes = (r: ReturnType<typeof report>) =>
  [...r.errors, ...r.warnings].map((i) => `${i.code} ${i.path}`);

describe("a reference to an id the party does not know", () => {
  const known = new Set(["oda", "road", "salt", "brannoc"]);
  const targets = {
    absent: [],
    "sound hidden container": [
      file("things/strongbox.md", thing("strongbox", "road", "capacity: 5\n")),
    ],
    "sound hidden thing": [
      file("things/strongbox.md", thing("strongbox", "road")),
    ],
    "broken hidden file": [
      file("things/strongbox.md", thing("strongbox", "road", "capacity: [5\n")),
    ],
  } as const;
  for (const [label, extra] of Object.entries(targets)) {
    it(`salt at a hidden container: ${label} gives the party no issue`, () => {
      const files = [
        file("things/salt.md", thing("salt", "strongbox")),
        ...extra,
      ];
      expect(codes(report(false, known, files))).toEqual([]);
    });
  }
  it("the GM's report keeps BAD_LOCATION and UNKNOWN_REFERENCE", () => {
    const salt = file("things/salt.md", thing("salt", "strongbox"));
    expect(
      codes(
        report(true, known, [
          salt,
          file("things/strongbox.md", thing("strongbox", "road")),
        ]),
      ),
    ).toContain("BAD_LOCATION things/salt.md");
    expect(codes(report(true, known, [salt]))).toContain(
      "UNKNOWN_REFERENCE things/salt.md",
    );
  });
  for (const [label, extra] of [
    ["absent", []],
    [
      "sound",
      [
        file(
          "places/ghost-town.md",
          '---\nbardo: place\nid: ghost-town\nname: "Ghost"\n---\n',
        ),
      ],
    ],
    [
      "broken",
      [file("places/ghost-town.md", "---\nbardo: place\nid: [ghost\n---\n")],
    ],
  ] as const)
    it(`a known NPC at ghost-town: ${label} gives the party no issue`, () => {
      const r = report(false, known, [
        file("npcs/brannoc.md", npc("ghost-town")),
        ...extra,
      ]);
      expect(codes(r).filter((c) => c.includes("brannoc"))).toEqual([]);
    });
  it("a reference between ids the party knows is still checked", () => {
    const r = report(false, new Set([...known, "box"]), [
      file("things/salt.md", thing("salt", "box")),
      file("things/box.md", thing("box", "road")),
    ]);
    expect(codes(r)).toContain("BAD_LOCATION things/salt.md");
  });
});
