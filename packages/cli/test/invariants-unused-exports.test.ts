// An export under packages/*/src that nothing outside tests names is dead code that its own tests
// keep looking alive. Delete it, or list it in KEPT with the test that needs it.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../..");

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === "dist" || name === "dist-test")
      return [];
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? filesUnder(path)
      : /\.(ts|mts|mjs)$/.test(name)
        ? [path]
        : [];
  });

const inRoot = (...parts: string[]) => filesUnder(join(ROOT, ...parts));

/** Where an export may be declared. */
const declaring = ["core", "cli", "mcp"].flatMap((p) =>
  inRoot("packages", p, "src"),
);

/** Where a name counts as used: shipped sources, tools, scripts and the golden-file generator. */
const consumers = [
  ...declaring,
  ...inRoot("tools"),
  ...inRoot("packages", "cli", "scripts"),
  join(ROOT, "packages/cli/test/golden/generate-golden.mts"),
].filter((f) => !/[\\/]test[\\/]/.test(f) || f.endsWith("generate-golden.mts"));

/**
 * Exports kept although only tests name them, as `file: name`, each with the test that needs it.
 */
const KEPT = new Set<string>([
  // session-zero.test.ts: the set is derived from the event registry; the test pins that it equals the build gate
  "packages/core/src/commands/setup.ts: SETUP_COMMANDS",
  // oracle.test.ts: states the oracle's reason key as a predicate
  "packages/core/src/log/events.ts: sameReason",
  // sights-beliefs-equal-store.test.ts: the log-only reference the lens's learned names are proved equal to
  "packages/core/src/playerView/beliefs.ts: seenNames",
  // sight-names.test.ts and noninterference/play.ts: read a sight as a player view would
  "packages/core/src/playerView/history.ts: readSight",
  // advancement.test.ts: writes a gain back as rule text
  "packages/core/src/rules/growth.ts: gainText",
  // the secrets tests: the GM-only text a player's strip must never contain
  "packages/core/src/secrets.ts: gmOnlyText",
  // sim.test.ts and sim-rumour-reach-and-money-loops.test.ts: the whereabouts of a world where nobody moves
  "packages/core/src/time/schedule.ts: staying",
  // world-routine.test.ts and world-routine-gen.test.ts: where a routine puts its NPC
  "packages/core/src/world/routine.ts: whereIs",
]);

const EXPORT =
  /^export (?:declare )?(?:async )?(?:const|let|function\*?|class|abstract class|type|interface|enum) ([A-Za-z_$][\w$]*)/gm;

const text = new Map(consumers.map((f) => [f, readFileSync(f, "utf8")]));

/** Names that appear only once in all of the shipped sources: their declaration. */
const unused = declaring.flatMap((file) => {
  const own = text.get(file) as string;
  return [...own.matchAll(EXPORT)]
    .map((m) => m[1] as string)
    .filter((name) => {
      const word = new RegExp(
        `(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`,
        "g",
      );
      let uses = 0;
      for (const t of text.values()) uses += t.match(word)?.length ?? 0;
      return uses === 1;
    })
    .map((name) => `${relative(ROOT, file)}: ${name}`);
});

describe("exports under packages/*/src", () => {
  it("the scan finds exports and consumers", () => {
    expect(declaring.length).toBeGreaterThan(100);
    expect(unused).not.toContain("packages/core/src/dice/dice.ts: roll");
    expect(
      [...(text.get(declaring[0] as string) as string).matchAll(EXPORT)]
        .length + declaring.length,
    ).toBeGreaterThan(0);
  });

  it("each is named by a file outside the tests, or is kept for a named test", () => {
    expect(unused.filter((e) => !KEPT.has(e))).toEqual([]);
    expect([...KEPT].filter((e) => !unused.includes(e))).toEqual([]);
  });
});
