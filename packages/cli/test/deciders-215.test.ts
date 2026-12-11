// Seven small decider defects (#215): each test fails on the commit before its fix.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const campaign = () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  return dir;
};
const codeOf = (r: { json?: Record<string, unknown> | null }) =>
  (r.json?.error as { code?: string } | undefined)?.code;

describe("flags that were accepted and ignored", () => {
  it("encounter add --from refuses conditions and writes nothing", async () => {
    const dir = campaign();
    await bardoIn(dir, "module", "on", "encounters");
    const r = await bardoIn(
      dir,
      "encounter",
      "add",
      "road",
      "--from",
      "starter:encounter-road",
      "--chance",
      "50",
      "--terrain",
      "swamp",
      "--time",
      "night",
      "--json",
    );
    expect(codeOf(r)).toBe("USAGE");
    expect(r.code).not.toBe(0);
    const again = await bardoIn(dir, "table", "show", "road", "--gm", "--json");
    expect(codeOf(again)).not.toBeUndefined();
  });

  it("create --assign refuses --at, --text and --by-rule", async () => {
    const dir = campaign();
    writeFileSync(
      join(dir, "rules/making.md"),
      `---\nbardo: creation\nid: making\nassign: true\nstats:\n  - grit: 2d6\n  - wits: 2d6\n---\n\nRoll.\n`,
    );
    await bardoIn(dir, "create", "ana", "Ana");
    const before = readFileSync(join(dir, "characters/ana.md"), "utf8");
    for (const flag of [
      ["--at", "lantern-inn"],
      ["--text", "tall"],
      ["--by-rule", "making"],
    ]) {
      const r = await bardoIn(
        dir,
        "create",
        "ana",
        "--assign",
        "grit=7",
        ...flag,
        "--json",
      );
      expect(codeOf(r), flag.join(" ")).toBe("USAGE");
    }
    expect(readFileSync(join(dir, "characters/ana.md"), "utf8")).toBe(before);
  });
});
