// The id grammar is written once, in core's campaign/path.ts. A copy of the pattern
// elsewhere is how a rule drifts, so a new one fails here.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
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

/** The files that may hold the literal: the definition and the grammars that differ from it on purpose. */
const ALLOWED = new Set([
  "core/src/campaign/path.ts",
  "core/src/world/atlas.ts",
  "core/src/story/threads.ts",
  "mcp/src/server.ts",
]);

describe("the id grammar", () => {
  it("has no copy of the id pattern outside its definition and the named variants", () => {
    const copies = readdirSync(PACKAGES)
      .flatMap((p) => sources(join(PACKAGES, p, "src")))
      .filter((f) => readFileSync(f, "utf8").includes("{0,63}"))
      .map((f) => relative(PACKAGES, f))
      .filter((f) => !ALLOWED.has(f));
    expect(copies).toEqual([]);
  });
});

describe("small predicates", () => {
  it("has one isPerson, in core's entity/entityFile.ts", () => {
    const copies = readdirSync(PACKAGES)
      .flatMap((p) => sources(join(PACKAGES, p, "src")))
      .filter((f) =>
        /(?:const|function) isPerson\b/.test(readFileSync(f, "utf8")),
      )
      .map((f) => relative(PACKAGES, f));
    expect(copies).toEqual(["core/src/entity/entityFile.ts"]);
  });
});
