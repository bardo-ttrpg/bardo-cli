import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { splitPartyFiles } from "../src/views/partyFiles.ts";

const f = (path: string, kind: string, id: string, at = "") => ({
  path,
  text: `---\nbardo: ${kind}\nid: ${id}\nname: "N"\n${at}---\n\nText.\n`,
});
const broken = (path: string, id: string) => ({
  path,
  text: `---\nbardo: npc\nid: ${id}\nat: [x\n---\n`,
});
const paths = (l: readonly { path: string }[]) => l.map((x) => x.path).sort();

describe("splitPartyFiles", () => {
  it("keeps every file when no two share an id", () => {
    const files = [f("npcs/a.md", "npc", "a"), f("places/b.md", "place", "b")];
    expect(splitPartyFiles(files, []).dropped).toEqual([]);
  });

  it("keeps a party member's character file, whatever the names sort like", () => {
    const files = [
      f("npcs/a-wren.md", "npc", "wren"),
      f("characters/wren.md", "character", "wren"),
      f("things/wren.md", "thing", "wren"),
    ];
    expect(paths(splitPartyFiles(files, ["wren"]).kept)).toEqual([
      "characters/wren.md",
    ]);
  });

  it("keeps the place a party character stands at, in the folder of places", () => {
    const files = [
      f("characters/wren.md", "character", "wren", "at: inn\n"),
      f("characters/inn.md", "place", "inn"),
      f("places/inn.md", "place", "inn"),
    ];
    expect(paths(splitPartyFiles(files, ["wren"]).kept)).toEqual([
      "characters/wren.md",
      "places/inn.md",
    ]);
  });

  it("keeps a broken file at the canonical path over a readable copy", () => {
    const files = [
      broken("characters/wren.md", "wren"),
      f("npcs/wren-2.md", "npc", "wren"),
    ];
    expect(paths(splitPartyFiles(files, ["wren"]).kept)).toEqual([
      "characters/wren.md",
    ]);
  });

  it("with no hint takes the only readable file, else the first canonical path in folder order", () => {
    const one = [broken("npcs/x.md", "x"), f("things/x.md", "thing", "x")];
    expect(paths(splitPartyFiles(one, []).kept)).toEqual(["things/x.md"]);
    const two = [f("things/x.md", "thing", "x"), f("npcs/x.md", "npc", "x")];
    expect(paths(splitPartyFiles(two, []).kept)).toEqual(["npcs/x.md"]);
  });

  it("is a partition, and gives the same answer in any order of files", () => {
    const pool = [
      f("npcs/h.md", "npc", "h"),
      f("npcs/a-h.md", "npc", "h"),
      f("things/h.md", "thing", "h"),
      broken("places/h.md", "h"),
      f("characters/w.md", "character", "w", "at: h\n"),
      f("characters/h.md", "place", "h"),
    ];
    fc.assert(
      fc.property(fc.shuffledSubarray(pool), (files) => {
        const a = splitPartyFiles(files, ["w"]);
        expect(paths([...a.kept, ...a.dropped])).toEqual(paths(files));
        const b = splitPartyFiles([...files].reverse(), ["w"]);
        expect(paths(b.kept)).toEqual(paths(a.kept));
      }),
    );
  });
});
