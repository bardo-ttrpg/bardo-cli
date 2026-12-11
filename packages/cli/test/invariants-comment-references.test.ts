// A comment points at something a reader can open: an issue, a file in the repository. Review
// rounds that exist nowhere, `origin/main` as a name for older code, and private reports do not
// qualify.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../..");
/** A path from the repository root, written with `/` on every platform. */
const rel = (f: string) => relative(ROOT, f).replaceAll(sep, "/");
const SELF = rel(import.meta.filename);

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === "dist" || name === "dist-test")
      return [];
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? filesUnder(path)
      : /\.(ts|mts)$/.test(name)
        ? [path]
        : [];
  });

const files = ["core", "cli", "mcp"]
  .flatMap((p) => [
    ...filesUnder(join(ROOT, "packages", p, "src")),
    ...filesUnder(join(ROOT, "packages", p, "test")),
  ])
  .concat(filesUnder(join(ROOT, "tools")))
  .filter((f) => rel(f) !== SELF);

/** What no comment may say. `origin/main` stays where a command checks that a commit is on it. */
const FORBIDDEN: readonly [string, RegExp, RegExp?][] = [
  ["a review round that exists nowhere", /[Rr]eview m\d|review round \d/i],
  [
    "a milestone's fix round or finding label",
    /\bm\d+[a-z]?-[a-z]|\bM\d+ fixes\b|(?<![\w-])[PF][123]?-[\dA-Z]\b/,
  ],
  ["`origin/main` as a name for older code", /origin\/main/, /is-ancestor/],
  ["a path in the owner's private reports", /private[\\/]reports/],
];

describe("comments in packages and tools", () => {
  it("name no review round, no `origin/main` as older code, no private report", () => {
    expect(files.length).toBeGreaterThan(300);
    const found = files.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .flatMap((line, i) =>
          FORBIDDEN.filter(
            ([, bad, allowed]) => bad.test(line) && !allowed?.test(line),
          ).map(([what]) => `${rel(f)}:${i + 1}: ${what}`),
        ),
    );
    expect(found).toEqual([]);
  });
});
