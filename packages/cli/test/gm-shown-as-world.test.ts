// Issue #260 (F): the GM's world report, and the refusals of fight and move, name an entity the
// party has not learned by its shown-as, never its real name.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseAtlas } from "@bardo/core";
import { afterAll, describe, expect, it } from "vitest";
import { bardoBin, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) cleanup(join(d, ".."));
});
const ok = (dir: string, ...args: string[]) => {
  const r = bardoBin(dir, [...args, "--json"]);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};

describe("GM views of a generated world", () => {
  it(
    "world --gm names a hidden ruler by its shown-as, text and --json, until the party learns the name",
    () => {
      const dir = copyExample();
      dirs.push(dir);
      ok(dir, "module", "on", "world");
      ok(dir, "module", "on", "factions");
      ok(dir, "world", "seed", "--seed", "0a1b2c3d", "--regions", "6");
      const atlas = parseAtlas(
        readFileSync(join(dir, "rules/world/atlas.md"), "utf8"),
      );
      if (!atlas.ok) throw new Error(atlas.issues.join());
      const pol = atlas.doc.polities[0];
      if (!pol) throw new Error("no polity");
      ok(
        dir,
        "world",
        "npc",
        pol.id,
        "--id",
        "veiled-ruler",
        "--shown-as",
        "a veiled ruler",
      );
      const views = () =>
        [
          bardoBin(dir, ["world", "--gm"]).stdout,
          bardoBin(dir, ["world", "--gm", "--json"]).stdout,
        ].join("\n");
      const hidden = views();
      expect(hidden).toContain("a veiled ruler [veiled-ruler]");
      expect(hidden).not.toContain(pol.ruler);
      ok(dir, "learn", "wren", "She gives her name", "--name", "veiled-ruler");
      expect(views()).toContain(`${pol.ruler} [veiled-ruler]`);
    },
    90_000 * SLOW,
  );

  it("fight and move refusals name a hidden person or place by its shown-as", () => {
    const dir = copyExample();
    dirs.push(dir);
    ok(dir, "module", "on", "exploration");
    ok(
      dir,
      "add",
      "npc",
      "Marcus Vale",
      "--id",
      "veiled-guest",
      "--shown-as",
      "a veiled guest",
      "--at",
      "lantern-inn",
    );
    const roll = bardoBin(dir, [
      "roll",
      "1d20",
      "--reason",
      "sneak",
      "--who",
      "wren",
      "--target",
      "veiled-guest",
      "--gm",
    ]);
    expect(roll.stdout).toContain("about a veiled guest");
    expect(roll.stdout).not.toContain("Marcus");
    ok(dir, "condition", "veiled-guest", "add", "defeated");
    const fight = bardoBin(dir, [
      "fight",
      "start",
      "wren",
      "veiled-guest",
      "--gm-reply",
    ]);
    expect(fight.code).not.toBe(0);
    expect(fight.stderr + fight.stdout).toContain(
      "a veiled guest is marked defeated",
    );
    expect(fight.stderr + fight.stdout).not.toContain("Marcus");
    ok(
      dir,
      "add",
      "place",
      "Corvin Hollow",
      "--id",
      "hollow",
      "--shown-as",
      "a mossy hollow",
      "--exit",
      "lantern-inn:10",
    );
    ok(dir, "hide", "hollow");
    const move = bardoBin(dir, [
      "move",
      "wren",
      "--to",
      "hollow",
      "--gm-reply",
    ]);
    expect(move.stderr + move.stdout).toContain(
      "a mossy hollow is a secret place",
    );
    expect(move.stderr + move.stdout).not.toContain("Corvin");
  });
});
