// A command file (one src/commands.ts registers) imports no other command file: what two
// commands share lives in a helper module (shared.ts, people.ts, clockLines.ts, ...).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "../src");
const DIR = join(SRC, "commands");

/** Command files: the ones src/commands.ts imports to register their commands. */
const commandFiles = new Set(
  [
    ...readFileSync(join(SRC, "commands.ts"), "utf8").matchAll(
      /from "\.\/commands\/(\w+)\.ts"/g,
    ),
  ]
    .map((m) => m[1] as string)
    .filter((f) => f !== "shared"),
);

/** The sibling files `file` imports or re-exports from. */
const siblingsOf = (file: string) =>
  [
    ...readFileSync(join(DIR, `${file}.ts`), "utf8").matchAll(
      /\bfrom\s+"\.\/(\w+)\.ts"/g,
    ),
  ].map((m) => m[1] as string);

/** A command that composes another command's sub-command, which is not a view helper. */
const COMPOSED = new Set(["world -> simulation"]);

describe("commands/ imports", () => {
  it("finds the command files and what they import", () => {
    expect(commandFiles.size).toBeGreaterThan(30);
    // the scan reads real imports: brief.ts imports the helper module people.ts and the command
    // world.ts imports simulation.ts, so a broken pattern cannot pass by finding none
    expect(siblingsOf("brief")).toContain("people");
    expect(siblingsOf("world")).toContain("simulation");
    expect(commandFiles.has("simulation")).toBe(true);
  });

  it("no file in commands/ imports a command file, but one that composes it", () => {
    const bad = readdirSync(DIR)
      .map((f) => f.replace(/\.ts$/, ""))
      .flatMap((file) =>
        siblingsOf(file)
          .filter(
            (dep) =>
              commandFiles.has(dep) && !COMPOSED.has(`${file} -> ${dep}`),
          )
          .map((dep) => `${file}.ts imports the command file ${dep}.ts`),
      );
    expect(
      bad,
      "Move what the two commands share into a helper module (shared.ts, people.ts, clockLines.ts, ...) and import that. Never add to COMPOSED to make this pass.",
    ).toEqual([]);
  });
});
