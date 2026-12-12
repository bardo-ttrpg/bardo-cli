import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

describe("a name whose id was made before slugify spelled its letters (#207)", () => {
  it("is refused ID_TAKEN, not made twice", async () => {
    const dir = copyExample();
    made.push(dir);
    const first = await bardoIn(dir, "add", "npc", "Søren", "--id", "s-ren");
    expect(first.code, first.stdout + first.stderr).toBe(0);
    const again = await bardoIn(dir, "add", "npc", "Søren", "--json");
    expect(again.stdout).toContain("ID_TAKEN");
    const other = await bardoIn(dir, "add", "npc", "Þór", "--json");
    expect(other.stdout).not.toContain("ID_TAKEN");
    const made2 = await bardoIn(dir, "add", "npc", "Æsir");
    expect(made2.stdout).toContain("aesir");
  });
});
