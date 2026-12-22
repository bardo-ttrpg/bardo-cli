// Issue #68, item 1, through bardo: a hidden name or a secret value written in a variant (case,
// accents either way, full width, a look-alike letter, a zero-width space) is hidden by the player
// views and refused in a recap, as the issue's repro on the-salt-road shows.
import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, tempDir } from "./helpers.ts";
import { SLOW } from "./slow.ts";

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

// The view a player reads (a record, kept as its sight and read back by history) and the recap
// check: whatever the view hides, the recap check refuses.
describe("the player view and the recap check agree (property)", () => {
  const c = (...codes: number[]) => String.fromCodePoint(...codes);
  const looks: Record<string, string[]> = {
    I: [c(0x406), "Ｉ", "i"],
    d: [c(0x501), "ｄ", "D"],
    e: [c(0x435), "é", "ë", "E"],
    o: [c(0x43e), c(0x3bf), "ö", "O"],
    s: [c(0x455), "S"],
    g: [c(0x261), "G"],
    r: ["R", "ŕ"],
    m: ["M", "ｍ"],
    A: [c(0x410), "Å", "a"],
    n: ["ñ", "N"],
    t: [c(0x442), "T"],
    h: [c(0x4bb), "H"],
  };
  // record refuses control characters
  const invisible = [ZWSP, c(0x2060), c(0xad), c(0xfe0f), "™", ""];
  const variant = (word: string) =>
    fc
      .tuple(
        ...Array.from(word, (ch) =>
          fc.tuple(
            fc.constantFrom(ch, ch, ...(looks[ch] ?? [])),
            fc.constantFrom("", "", "", ...invisible),
          ),
        ),
      )
      .map((p) =>
        p.map(([l, z], i) => (i === p.length - 1 ? l : l + z)).join(""),
      );
  const said = fc
    .tuple(
      fc.constantFrom("We met", "Then", "At dusk", "Later, near the well,"),
      fc.constantFrom(...invisible, " "),
      fc.constantFrom("Ide", "Jose", "Angstrom", "Mara", "Ida").chain(variant),
      fc.constantFrom(...invisible, " "),
      fc.constantFrom("came.", "was there.", "sang."),
    )
    .map(([a, b, n, d, e]) => `${a} ${b}${n}${d} ${e}`);
  it(
    "record, read back by history, against session end --recap",
    async () => {
      const dir = await salt();
      await ok(dir, "session", "start");
      await fc.assert(
        fc.asyncProperty(said, async (text) => {
          await ok(dir, "record", text);
          const out = (await ok(dir, "history", "-n", "1", "--as", "oda"))
            .stdout;
          const hid = ["[hidden]", "a hooded pilgrim", "a quiet fisher"].some(
            (h) => out.includes(h),
          );
          const r = await bardoIn(
            dir,
            "session",
            "end",
            "--recap",
            text,
            "--json",
          );
          if (r.code === 0) await ok(dir, "session", "start");
          if (hid)
            expect(r.json, `${text}\n${out}`).toMatchObject({
              error: { code: "RECAP_LEAK" },
            });
        }),
        { numRuns: 25 },
      );
    },
    120_000 * SLOW,
  );
});
