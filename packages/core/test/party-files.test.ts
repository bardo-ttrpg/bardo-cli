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
  it("leaves a file outside the entity folders alone, whatever id it names", () => {
    const files = [
      f("npcs/a.md", "npc", "a"),
      f("notes/a.md", "npc", "a"),
      f("a.md", "npc", "a"),
    ];
    expect(splitPartyFiles(files, []).dropped).toEqual([]);
  });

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

  it("keeps the file at the canonical path of the kind the only readable copy has, broken or not", () => {
    // a copy in characters/ that reads as an NPC, and the broken npcs/ file of the same id
    const files = [
      f("characters/hollis.md", "npc", "hollis", "at: inn\n"),
      broken("npcs/hollis.md", "hollis"),
    ];
    const split = splitPartyFiles(files, []);
    expect(paths(split.kept)).toEqual(["npcs/hollis.md"]);
    expect(paths(split.dropped)).toEqual(["characters/hollis.md"]);
  });

  it("never keeps the only readable file when it is not at its kind's canonical path", () => {
    const files = [
      f("things/x-copy.md", "thing", "x"),
      broken("places/x.md", "x"),
      broken("npcs/x.md", "x"),
    ];
    // no canonical thing path: the first canonical path in folder order, not the readable file
    expect(paths(splitPartyFiles(files, []).kept)).toEqual(["npcs/x.md"]);
  });

  it("falls back to the first canonical path when the hinted kind has no file at its path", () => {
    const files = [
      f("npcs/w.md", "npc", "w"),
      f("things/w.md", "thing", "w"),
      f("things/w-2.md", "thing", "w"),
    ];
    expect(paths(splitPartyFiles(files, ["w"]).kept)).toEqual(["npcs/w.md"]);
  });

  it("takes a place hint from the standing character even when a copy sorts first", () => {
    const files = [
      f("characters/w.md", "character", "w", "at: inn\n"),
      f("npcs/inn.md", "npc", "inn"),
      f("places/inn.md", "place", "inn"),
      f("things/inn.md", "thing", "inn"),
    ];
    expect(paths(splitPartyFiles(files, ["w"]).kept)).toEqual([
      "characters/w.md",
      "places/inn.md",
    ]);
  });

  it("orders folders characters, npcs, places, things, factions, whatever the order of files", () => {
    const all = [
      ["factions", "faction"],
      ["things", "thing"],
      ["places", "place"],
      ["npcs", "npc"],
      ["characters", "character"],
    ] as const;
    for (let i = 0; i < all.length; i++) {
      const rest = all.slice(i);
      const files = rest.map(([d, k]) => f(`${d}/z.md`, k, "z"));
      const want = rest[rest.length - 1];
      expect(paths(splitPartyFiles(files, []).kept)).toEqual([
        `${want?.[0]}/z.md`,
      ]);
    }
  });

  it("drops a copy in factions/ and keeps a faction that has none", () => {
    const files = [
      f("factions/guild.md", "faction", "guild"),
      f("npcs/guild.md", "npc", "guild"),
      f("factions/watch.md", "faction", "watch"),
    ];
    const split = splitPartyFiles(files, []);
    expect(paths(split.kept)).toEqual(["factions/watch.md", "npcs/guild.md"]);
    expect(paths(split.dropped)).toEqual(["factions/guild.md"]);
    const only = [
      f("factions/guild.md", "faction", "guild"),
      f("factions/guild-2.md", "faction", "guild"),
    ];
    expect(paths(splitPartyFiles(only, []).kept)).toEqual([
      "factions/guild.md",
    ]);
  });

  it("groups a broken file by the id in its header, else by its name, and ignores files outside the entity folders", () => {
    const files = [
      f("npcs/a.md", "npc", "a"),
      {
        path: "places/a-copy.md",
        text: "---\nbardo: place\nid: a\nat: [x\n---\n",
      },
      { path: "things/a.md", text: "---\nbardo: thing\nat: [x\n---\n" },
      { path: "notes/a.md", text: "---\nbardo: npc\nid: a\n---\n" },
      { path: "npcs/a.txt", text: "---\nbardo: npc\nid: a\n---\n" },
      { path: "npcs/sub/a.md", text: "---\nbardo: npc\nid: a\n---\n" },
      { path: "deep/npcs/a.md", text: "---\nbardo: npc\nid: a\n---\n" },
      { path: "npcs/a.md.bak", text: "---\nbardo: npc\nid: a\n---\n" },
      { path: "npcs/plain.md", text: "no header" },
    ];
    const split = splitPartyFiles(files, []);
    expect(paths(split.dropped)).toEqual(["places/a-copy.md", "things/a.md"]);
    expect(split.kept).toHaveLength(7);
  });

  it("takes a party member's character file over the only readable copy, whatever its kind", () => {
    const files = [broken("characters/w.md", "w"), f("npcs/w.md", "npc", "w")];
    expect(paths(splitPartyFiles(files, ["w"]).kept)).toEqual([
      "characters/w.md",
    ]);
  });

  it("with no file at a canonical path, keeps the first by folder order, then by name", () => {
    const files = [
      f("things/x-b.md", "thing", "x"),
      f("npcs/x-b.md", "npc", "x"),
      f("npcs/x-a.md", "npc", "x"),
      f("places/x-a.md", "place", "x"),
    ];
    const split = splitPartyFiles(files, []);
    expect(paths(split.kept)).toEqual(["npcs/x-a.md"]);
    expect(split.kept).toHaveLength(1);
    const swapped = splitPartyFiles([...files].reverse(), []);
    expect(paths(swapped.kept)).toEqual(["npcs/x-a.md"]);
  });

  it("orders the files left by folder before name", () => {
    const files = [
      f("factions/x-a.md", "faction", "x"),
      f("things/x-z.md", "thing", "x"),
    ];
    expect(paths(splitPartyFiles(files, []).kept)).toEqual(["things/x-z.md"]);
  });

  it("passes over a file at a canonical path whose header says another kind", () => {
    const files = [
      f("npcs/x.md", "thing", "x"),
      f("things/x.md", "thing", "x"),
    ];
    expect(paths(splitPartyFiles(files, []).kept)).toEqual(["things/x.md"]);
  });

  it("does not count a file with no entity header as a file of its id", () => {
    const files = [
      { path: "npcs/x.md", text: "no header at all\n" },
      f("things/x.md", "thing", "x"),
    ];
    const split = splitPartyFiles(files, []);
    expect(split.dropped).toEqual([]);
    expect(split.kept).toHaveLength(2);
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
