// The vehicle, upkeep and crafting recipes of `bardo guide recipes`, run as written: each is
// only existing commands, so this pins that they still carry people, cargo and costs.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const campaign = () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  return dir;
};
const run = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r.stdout;
};

describe("recipes for vehicles, upkeep and crafting", () => {
  it(
    "a vehicle is a place: sailing takes who and what is aboard",
    async () => {
      const dir = campaign();
      await run(dir, "add", "place", "The Gull", "--id", "gull");
      await run(dir, "add", "place", "Far Dock", "--id", "far-dock");
      await run(dir, "exit", "lantern-inn", "gull", "--minutes", "1", "--both");
      await run(dir, "move", "wren", "--to", "gull");
      await run(dir, "add", "thing", "Sea chest", "--at", "gull");
      await run(dir, "exit", "lantern-inn", "gull", "--remove", "--both");
      await run(dir, "time", "advance", "2d");
      await run(dir, "exit", "far-dock", "gull", "--minutes", "1", "--both");
      const aboard = await run(dir, "scene", "--as", "wren");
      expect(aboard).toContain("[gull]");
      expect(aboard).toContain("Sea chest");
      expect(aboard).toContain("[far-dock]");
      expect(aboard).not.toContain("[lantern-inn]");
    },
    60_000 * SLOW,
  );

  it(
    "upkeep fires for the GM alone, once per period",
    async () => {
      const dir = campaign();
      await run(
        dir,
        "time",
        "schedule",
        "Upkeep due at the keep: 50",
        "--in",
        "30d",
        "--every",
        "30d",
        "--gm",
      );
      expect(await run(dir, "time", "advance", "65d")).not.toContain("Upkeep");
      expect(await run(dir, "history")).not.toContain("Upkeep");
      const gm = await run(dir, "brief", "--gm");
      expect(gm.match(/Fired \(GM only\) g1: Upkeep/g)).toHaveLength(2);
    },
    60_000 * SLOW,
  );

  it(
    "the recipes say what the flows need to work",
    async () => {
      const dir = campaign();
      await run(dir, "module", "on", "economy", "downtime");
      const text = await run(dir, "guide", "recipes");
      expect(text).toContain("set it first (`bardo counter <who> sword =0`)");
      expect(text).toContain("--force --reason upkeep");
      expect(text).toContain("charge one upkeep per line");
    },
    60_000 * SLOW,
  );

  it(
    "an activity uses up materials and raises progress",
    async () => {
      const dir = campaign();
      await run(dir, "module", "on", "downtime");
      writeFileSync(
        join(dir, "rules/smithing.md"),
        `---
bardo: activity
id: smithing
name: "Smithing"
check: notice
every: day
cost:
  - self iron -2
results:
  - success: self sword +1
  - clue: self sword +1
  - nothing: self sword +1
---
`,
      );
      await run(dir, "check", "--accept");
      await run(dir, "rules", "approve", "notice");
      await run(dir, "rules", "approve", "smithing");
      await run(dir, "counter", "wren", "iron", "=4");
      await run(dir, "counter", "wren", "sword", "=0");
      await run(dir, "downtime", "wren", "smithing", "--for", "2d");
      const sheet = await run(dir, "scene", "--as", "wren");
      expect(sheet).toContain("iron=0");
      expect(sheet).toContain("sword=2");
    },
    60_000 * SLOW,
  );
});
