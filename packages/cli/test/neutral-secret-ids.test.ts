// A secret place or faction made without --shown-as or --id gets a neutral id; the party sees
// the real name only after it learns the place, and the id stays the same.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const campaign = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await ok(dir, "module", "on", "exploration");
  await ok(dir, "module", "on", "factions");
  await ok(dir, "setup", "done");
  return dir;
};
const VIEWS = [
  ["scene"],
  ["history", "-n", "100"],
  ["history", "--as", "wren"],
  ["search", "tide"],
  ["brief", "--long"],
  ["map"],
  ["faction"],
];
const party = async (dir: string) => {
  const out: string[] = [];
  for (const v of VIEWS)
    for (const json of [[], ["--json"]])
      out.push((await bardoIn(dir, ...v, ...json)).stdout);
  return out.join("\n");
};
const NAME = /tide|caves|pale hand|pale-hand/i;

describe("neutral ids for secret places and factions", () => {
  it("numbers secret places and says why", async () => {
    const dir = await campaign();
    const first = await ok(dir, "add", "place", "The Tide Caves", "--gm");
    expect(first.stdout).toContain("Added place place-1 (places/place-1.md)");
    expect(first.stdout).toContain("neutral because the place is secret");
    expect(first.stdout).toContain("--id");
    const second = await ok(dir, "add", "place", "The Pale Hand Hall", "--gm");
    expect(second.stdout).toContain("place-2");
    const faction = await ok(dir, "add", "faction", "The Pale Hand", "--gm");
    expect(faction.stdout).toContain("faction-1");
    expect(existsSync(join(dir, "places/place-2.md"))).toBe(true);
  });
  it("keeps --id, --shown-as and the open id", async () => {
    const dir = await campaign();
    await ok(dir, "add", "place", "A", "--gm", "--id", "cellar-b");
    const shown = await ok(
      dir,
      "add",
      "place",
      "The Old Hold",
      "--gm",
      "--shown-as",
      "a dark opening",
    );
    expect(shown.stdout).toContain("dark-opening");
    expect(shown.stdout).not.toContain("neutral");
    const open = await ok(dir, "add", "place", "The Tide Caves");
    expect(open.stdout).toContain("the-tide-caves");
    expect(open.stdout).not.toContain("neutral");
  });
  it("plays through: exit, hidden from the party, learned, same id", async () => {
    const dir = await campaign();
    const before = await party(dir);
    await ok(
      dir,
      "add",
      "place",
      "The Tide Caves",
      "--gm",
      "--exit",
      "square:5",
    );
    await ok(dir, "exit", "square", "place-1", "--minutes", "5", "--gm");
    const hidden = await party(dir);
    expect(hidden).not.toMatch(NAME);
    expect(hidden).not.toContain("place-1");
    expect(hidden).toBe(before);
    await ok(dir, "move", "wren", "--to", "square");
    await ok(dir, "discover", "place-1", "--by", "wren");
    const map = (await ok(dir, "map")).stdout;
    expect(map).toContain("Tide Caves");
    expect(existsSync(join(dir, "places/place-1.md"))).toBe(true);
    expect((await ok(dir, "map", "--gm")).stdout).toContain("place-1");
    await ok(dir, "move", "wren", "--to", "place-1");
    expect((await ok(dir, "scene")).stdout).toContain("Tide Caves");
    expect((await ok(dir, "check", "--gm")).stdout).not.toContain(
      "ID_REVEALS_NAME",
    );
  });
  it("check --gm warns about an older secret place, and a party check does not", async () => {
    const dir = await campaign();
    writeFileSync(
      join(dir, "places/the-tide-caves.md"),
      '---\nbardo: place\nid: the-tide-caves\nname: "The Tide Caves"\nhidden: true\nexits: []\n---\n',
    );
    expect((await bardoIn(dir, "check", "--gm")).stdout).toContain(
      "ID_REVEALS_NAME",
    );
    expect((await bardoIn(dir, "check")).stdout).not.toContain("tide");
    expect(
      readFileSync(join(dir, "places/the-tide-caves.md"), "utf8"),
    ).toContain("hidden: true");
  });
  it("check --gm says nothing about a neutral id, even for a place named Place", async () => {
    const dir = await campaign();
    await ok(dir, "add", "place", "The Old Place", "--gm");
    expect((await bardoIn(dir, "check", "--gm")).stdout).not.toContain(
      "ID_REVEALS_NAME",
    );
  });
  it("skips a hand-made place-1 file, and after undo the next secret place is fine", async () => {
    const dir = await campaign();
    writeFileSync(
      join(dir, "places/place-1.md"),
      '---\nbardo: place\nid: place-1\nname: "Mill Lane"\nexits: []\n---\n',
    );
    await ok(dir, "check", "--accept");
    const r = await ok(dir, "add", "place", "The Tide Caves", "--gm");
    expect(r.stdout).toContain("place-2");
    await ok(dir, "undo", "--gm");
    expect(existsSync(join(dir, "places/place-2.md"))).toBe(false);
    const again = await ok(dir, "add", "place", "The Salt Vault", "--gm");
    expect(again.stdout).toContain("place-2");
    expect(readFileSync(join(dir, "places/place-2.md"), "utf8")).toContain(
      "Salt Vault",
    );
    expect(await party(dir)).not.toMatch(NAME);
    expect((await bardoIn(dir, "check", "--json")).json).toMatchObject({
      data: { errors: [] },
    });
  });
});

describe("neutral ids for GM clocks", () => {
  const idOf = (out: string) => /clock-e[0-9a-f]+/.exec(out)?.[0] ?? "";
  it("a GM clock id holds none of its name, a public clock keeps its name", async () => {
    const dir = await campaign();
    const open = await ok(dir, "clock", "add", "The Cult Rises", "6");
    expect(open.stdout).toContain("the-cult-rises-e");
    const gm = await ok(dir, "clock", "add", "The Cult Rises", "6", "--gm");
    const id = idOf(gm.stdout);
    expect(id).not.toBe("");
    expect(gm.stdout).not.toMatch(/cult-rises/);
    expect((await ok(dir, "clock", "tick", id, "--gm")).stdout).not.toMatch(
      /cult-rises/,
    );
    expect((await ok(dir, "clock", "show", id, "--gm")).stdout).toContain(id);
    expect((await ok(dir, "clock", "--gm")).stdout).toContain(id);
    expect((await ok(dir, "check", "--gm")).stdout).not.toContain(
      "ID_REVEALS_NAME",
    );
    await ok(dir, "clock", "remove", id, "--gm");
  });
  it("check --gm warns about a GM clock whose id holds a word of its name; a party check says nothing", async () => {
    const dir = await campaign();
    await ok(
      dir,
      "clock",
      "add",
      "The Cult Rises",
      "6",
      "--gm",
      "--id",
      "cult",
    );
    const gm = await bardoIn(dir, "check", "--gm");
    expect(gm.stdout).toContain("ID_REVEALS_NAME");
    expect((await bardoIn(dir, "check")).stdout).not.toMatch(/cult/i);
  });
});
