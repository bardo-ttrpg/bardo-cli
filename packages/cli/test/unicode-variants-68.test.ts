// Issue #68, item 1, through bardo: a hidden name or a secret value written in a variant (case,
// accents either way, full width, a look-alike letter, a zero-width space) is hidden by the player
// views and refused in a recap, as the issue's repro on the-salt-road shows.
import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, tempDir } from "./helpers.ts";

const SALT = fileURLToPath(
  new URL("../../../examples/the-salt-road", import.meta.url),
);
const AT = "drosdraedale-0a114e";
const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
/** the-salt-road, with Ide, Zoë Brontë and Jose hidden where the party is, and Hob's secret. */
const salt = async () => {
  const home = tempDir();
  made.push(home);
  const dir = join(home, "c");
  cpSync(SALT, dir, { recursive: true });
  for (const [name, shown] of [
    ["Ide", "a hooded pilgrim"],
    ["Zoë Brontë", "a red-haired girl"],
    ["Jose", "a quiet fisher"],
  ] as const)
    await ok(dir, "add", "npc", name, "--shown-as", shown, "--at", AT);
  await ok(dir, "add", "npc", "Hob", "--secret", "code=Ångström", "--at", AT);
  return dir;
};
const ZWSP = "​";
const CYRILLIC_I = "І";

describe("unicode variants of a hidden name or a secret (issue #68)", () => {
  it("the views hide each variant", async () => {
    const dir = await salt();
    for (const [text, shown] of [
      [
        `Íde, Idé, ＩＤＥ, ${CYRILLIC_I}de, I${ZWSP}de came.`,
        "a hooded pilgrim, a hooded pilgrim, a hooded pilgrim, a hooded pilgrim, a hooded pilgrim came.",
      ],
      ["Zoe Bronte came.", "a red-haired girl came."],
      ["Code was Angstrom.", "Code was [hidden]."],
      ["José came.", "a quiet fisher came."],
    ] as const) {
      await ok(dir, "record", text);
      for (const view of [[], ["--as", "oda"]]) {
        const out = (await ok(dir, "history", "-n", "1", ...view)).stdout;
        expect(out, text).toContain(shown);
      }
    }
  });
  it("the recap check refuses each variant", async () => {
    const dir = await salt();
    await ok(dir, "session", "start");
    for (const recap of [
      "We met Idé.",
      "We met Íde.",
      "We met ＩＤＥ.",
      `We met I${ZWSP}de.`,
      `We met ${CYRILLIC_I}de.`,
      "Zoe Bronte came.",
      "Code was Angstrom.",
      "José came.",
    ]) {
      const r = await bardoIn(
        dir,
        "session",
        "end",
        "--recap",
        recap,
        "--json",
      );
      expect(r.json, recap).toMatchObject({ error: { code: "RECAP_LEAK" } });
    }
  });
});
