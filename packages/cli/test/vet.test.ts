// bardo vet (#168): the GM's check of a draft narration. It is missing on main, so every test
// here fails there (an unknown command, exit 1).
import { readFileSync, writeFileSync } from "node:fs";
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
const vet = (dir: string, text: string, ...more: string[]) =>
  bardoIn(dir, "vet", "--gm", `--text=${text}`, ...more);
const codeOf = (r: { json: unknown }) =>
  (r.json as { error?: { code: string } } | null)?.error?.code;

describe("bardo vet", () => {
  it("says one short line and exits 0 for a clean draft, the shown-as included", async () => {
    const dir = await campaign();
    const r = await vet(dir, "A hooded pilgrim sits by the fire.");
    expect(r.code).toBe(0);
    expect(r.stdout.trim().split("\n")).toEqual([
      "GM VIEW (spoilers)",
      "Clean: nothing the party may not hear.",
    ]);
    expect((await vet(dir, "A hooded pilgrim.", "--json")).json).toMatchObject({
      ok: true,
      data: { clean: true, findings: [] },
    });
  });

  it("names a hidden name with the shown-as to use, exit 2, NARRATION_LEAK in --json", async () => {
    const dir = await campaign();
    const r = await vet(dir, "Sister Ide nods at you.");
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("HIDDEN_NAME “Sister Ide”");
    expect(r.stderr).toContain("Say “a hooded pilgrim” instead.");
    const j = await vet(dir, "Sister Ide nods at you.", "--json");
    expect(j.code).toBe(2);
    expect(codeOf(j)).toBe("NARRATION_LEAK");
  });

  it("reads a folded spelling and an alias", async () => {
    const dir = await campaign();
    const folded = await vet(dir, "Then Ïde spoke.");
    expect(folded.code).toBe(2);
    expect(folded.stderr).toContain("HIDDEN_NAME “Ide”");
    const file = join(dir, "npcs/hooded-pilgrim.md");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        "shown_as:",
        'aliases: ["Old Marrow"]\nshown_as:',
      ),
    );
    const alias = await vet(dir, "Old Marrow smiles.");
    expect(alias.code).toBe(2);
    expect(alias.stderr).toContain("HIDDEN_NAME “Old Marrow”");
  });

  it("names a secret value and GM-only text: keep this unsaid", async () => {
    const dir = await campaign();
    const r = await vet(
      dir,
      "She keeps the cellar key. She took the bell's clapper so the bell could not ring the alarm.",
    );
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("SECRET_VALUE “the cellar key”");
    expect(r.stderr).toContain("GM_ONLY_TEXT “She took the bell's clapper");
    expect(r.stderr.match(/Keep this unsaid/g)).toHaveLength(2);
  });

  it("passes a name once the party has learned it", async () => {
    const dir = await campaign();
    expect((await vet(dir, "Sister Ide nods.")).code).toBe(2);
    const learn = await bardoIn(
      dir,
      "learn",
      "wren",
      "The pilgrim gives her name, Sister Ide.",
      "--name",
      "hooded-pilgrim",
    );
    expect(learn.code, learn.stderr).toBe(0);
    expect((await vet(dir, "Sister Ide nods.")).code).toBe(0);
  });

  it("is a GM command: without --gm it refuses and says nothing of the draft", async () => {
    const dir = await campaign();
    const hidden = await bardoIn(dir, "vet", "--text=Sister Ide nods.");
    const plain = await bardoIn(dir, "vet", "--text=Nobody nods.");
    expect(hidden.code).toBe(1);
    expect(hidden.stdout).toBe(plain.stdout);
    expect(hidden.stderr).toBe(plain.stderr);
    expect(hidden.stderr + hidden.stdout).not.toMatch(/Ide|hooded/);
    const j = await bardoIn(dir, "vet", "--text=Sister Ide nods.", "--json");
    expect(codeOf(j)).toBe("USAGE");
    expect(JSON.stringify(j.json)).not.toMatch(/Ide/);
  });

  it("refuses an empty draft", async () => {
    const dir = await campaign();
    expect(codeOf(await vet(dir, "  ", "--json"))).toBe("BAD_TEXT");
  });

  it("changes nothing in the campaign", async () => {
    const dir = await campaign();
    const log = async () =>
      (await bardoIn(dir, "history", "-n", "100", "--json")).stdout;
    const before = await log();
    await vet(dir, "Sister Ide nods.");
    await vet(dir, "Nobody.");
    expect(await log()).toBe(before);
  });
});
