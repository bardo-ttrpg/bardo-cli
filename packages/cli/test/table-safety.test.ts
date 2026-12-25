// Audit items: the line check on a draft, module switches kept from player views, what a
// re-answered modules question switched, and the fight-rules warning.
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const campaign = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  expect((await bardoIn(dir, "setup", "done")).code).toBe(0);
  return dir;
};
const run = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stderr}`).toBe(0);
  return r.stdout;
};

describe("vet reads a draft against the lines", () => {
  it("warns LINE_CROSSED, exits 0, and also names it beside a leak", async () => {
    const dir = await campaign();
    await run(dir, "limits", "add", "line", "spiders");
    const r = await bardoIn(dir, "vet", "--gm", "--text=A spider drops.");
    expect(r.code).toBe(0);
    expect(r.stdout + r.stderr).toContain("LINE_CROSSED");
    expect(r.stdout).not.toContain("Clean:");
    const leak = await bardoIn(
      dir,
      "vet",
      "--gm",
      "--text=Sister Ide drops a spider.",
    );
    expect(leak.code).toBe(2);
    expect(leak.stderr).toContain("LINE_CROSSED");
  });
});

describe("module switches are the GM's alone", () => {
  it("shows none of them in a player view, and all of them to the GM", async () => {
    const dir = await campaign();
    await run(dir, "module", "off", "factions");
    await run(dir, "module", "on", "puzzles");
    await run(dir, "setup", "answer", "modules", "world", "combat");
    await run(dir, "undo", "--gm");
    for (const view of [[], ["--as", "wren"]]) {
      const seen =
        (await run(dir, "history", ...view)) +
        (view.length ? "" : await run(dir, "brief"));
      expect(seen).not.toMatch(/Switched|Modules|factions|puzzles/i);
    }
    expect(await run(dir, "history", "--gm")).toContain("Switched on: Puzzles");
    expect(await run(dir, "brief", "--gm")).toContain("## Modules");
  });
});

describe("answering modules after setup", () => {
  it("says what it switched on and off", async () => {
    const dir = await campaign();
    const out = await run(
      dir,
      "setup",
      "answer",
      "modules",
      "world",
      "puzzles",
    );
    expect(out).toContain("Switched on: puzzles.");
    expect(out).toContain("Switched off: calendar, combat.");
  });
});

describe("a fight with no combat rule", () => {
  it("names bardo fight settings", async () => {
    const dir = await campaign();
    await run(dir, "fight", "settings", "--rule", "none");
    const { writeFileSync, readFileSync } = await import("node:fs");
    const file = join(dir, "bardo.json");
    const config = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...config, combat: null }, null, 2));
    await bardoIn(dir, "check", "--accept");
    const out = await bardoIn(dir, "fight", "start", "wren", "tamsin");
    expect(out.stdout + out.stderr).toContain("COMBAT_RULES_UNSET");
    expect(out.stdout + out.stderr).toContain("bardo fight settings");
  });
});
