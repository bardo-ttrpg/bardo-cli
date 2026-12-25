// packages/core has no clock, randomness, process or crypto access. Biome bans
// the imports; this scan covers the globals Biome does not.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../core/src", import.meta.url));
const sources = (dir = SRC): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : e.name.endsWith(".ts")
        ? [join(dir, e.name)]
        : [],
  );
const code = (file: string) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join("\n");

/** The specifiers of the imports a core file makes, `import()` included. */
const specifiersOf = (text: string) =>
  [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g)].map(
    (m) => m[1] as string,
  );

/** The core files outside commands/ (index.ts excepted) that import a command file. */
export const commandImporters = (files: Record<string, string>) =>
  Object.entries(files)
    .filter(([name]) => name !== "index.ts" && !name.startsWith("commands/"))
    .filter(([, text]) =>
      specifiersOf(text).some((s) => /(^|\/)commands(\/|$)/.test(s)),
    )
    .map(([name]) => name);

const BANNED: [string, RegExp][] = [
  ["Math.random", /\bMath\.random\b/],
  [
    "the clock",
    /\bDate\.now\b|\bnew Date\b|(?<![.\w])Date\(|\bperformance\.now\b/,
  ],
  ["Node globals", /\bprocess\.(env|argv|stdout|stderr|exit|cwd)\b/],
  [
    "crypto",
    /\b(globalThis\.)?crypto\.(randomInt|getRandomValues|randomUUID)\b/,
  ],
  ["timers", /\bsetTimeout\b|\bsetInterval\b/],
];

describe("packages/core is pure", () => {
  it("the scan finds the core modules", () => {
    expect(sources().length).toBeGreaterThan(60);
  });
  it("refuses a planted import of a command file, at any depth", () => {
    for (const spec of [
      "./commands/add.ts",
      "../commands/add.ts",
      "../../commands/add.ts",
      "./commands/index.ts",
    ])
      expect(
        commandImporters({ "plan.ts": `import { x } from "${spec}";` }),
      ).toEqual(["plan.ts"]);
    expect(
      commandImporters({ "index.ts": 'export * from "./commands/index.ts";' }),
    ).toEqual([]);
    expect(
      commandImporters({
        "commands/add.ts": 'import { x } from "./shared.ts";',
      }),
    ).toEqual([]);
  });

  it("no core file outside commands/ imports from it but index.ts: put what a command and another module share in that module's own folder", () => {
    const files = Object.fromEntries(
      sources().map((f) => [relative(SRC, f), readFileSync(f, "utf8")]),
    );
    expect(
      commandImporters(files),
      "Put what a command and another module share in that module's own folder (story/, knowledge/, sight/, ...) and have the command import it from there.",
    ).toEqual([]);
  });

  it("sees the clock read through a bare Date()", () => {
    expect(
      BANNED.filter(([, re]) => re.test("const s = Date();")),
    ).toHaveLength(1);
  });

  for (const [what, re] of BANNED)
    it(`no source file touches ${what}`, () => {
      expect(
        sources().filter((f) => re.test(code(f))),
        `packages/core is pure: take ${what} as an argument and pass it in from packages/cli. Never add an exception to make this pass.`,
      ).toEqual([]);
    });
});
