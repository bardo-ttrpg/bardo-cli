// The id grammar is written once, in core's guards.ts (`ID_SOURCE`). A copy of the pattern
// elsewhere is how a rule drifts, so a new one fails here.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PACKAGES = fileURLToPath(new URL("../..", import.meta.url));
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? e.name === "node_modules" || e.name === "dist"
        ? []
        : sources(join(dir, e.name))
      : e.name.endsWith(".ts")
        ? [join(dir, e.name)]
        : [],
  );

/** The one line of each file that may hold the id pattern: the definition and the grammars that differ from it on purpose. */
const ID_LINES = new Map([
  ["core/src/guards.ts", 'export const ID_SOURCE = "[a-z][a-z0-9_-]{0,63}";'],
  ["core/src/world/atlas.ts", "const ATLAS_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;"],
  [
    "core/src/story/threads.ts",
    "const FACT_KEY = /^[a-z0-9_][a-z0-9_-]{0,63}$/;",
  ],
  ["mcp/src/server.ts", null],
]);
/** The lines that read a run of digits inside a larger pattern; a bare number is `parseNat` (guards.ts). */
const NAT_LINES = new Map([
  [
    "core/src/guards.ts",
    "s !== undefined && /^\\d{1,15}$/.test(s) ? Number(s) : null;",
  ],
  [
    "core/src/hash.ts",
    'export const MADE_TAIL = "(?:\\\\d{1,15}|[0-9a-f]{12})";',
  ],
  [
    "core/src/story/threads.ts",
    "const fd = /^Found: (\\S+) ev:(\\d{1,15})$/.exec(line);",
  ],
  [
    "cli/src/journal.ts",
    "const PRUNE_PATH = /^\\.bardo\\/undo\\/(\\d{1,15})\\.json$/;",
  ],
]);

const linesWith = (needle: string) =>
  readdirSync(PACKAGES)
    .flatMap((p) => sources(join(PACKAGES, p, "src")))
    .flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .filter((l) => l.includes(needle))
        .map(
          (l) => `${relative(PACKAGES, f).replaceAll(sep, "/")}: ${l.trim()}`,
        ),
    );
const unlisted = (needle: string, allowed: Map<string, string | null>) =>
  linesWith(needle).filter((l) => {
    const file = l.slice(0, l.indexOf(": "));
    const want = allowed.get(file);
    return want === undefined || (want !== null && l !== `${file}: ${want}`);
  });

describe("the id grammar", () => {
  it("has no copy of the id pattern outside its definition and the named variants", () => {
    expect(unlisted("{0,63}", ID_LINES)).toEqual([]);
  });
  it("has no copy of the whole-number pattern outside parseNat and the listed lines", () => {
    expect(unlisted("\\d{1,15}", NAT_LINES)).toEqual([]);
  });
});

describe("small predicates", () => {
  it("has one isPerson, in core's entity/entityFile.ts", () => {
    const copies = readdirSync(PACKAGES)
      .flatMap((p) => sources(join(PACKAGES, p, "src")))
      .filter((f) =>
        /(?:const|function) isPerson\b/.test(readFileSync(f, "utf8")),
      )
      .map((f) => relative(PACKAGES, f).replaceAll(sep, "/"));
    expect(copies).toEqual(["core/src/entity/entityFile.ts"]);
  });
});
