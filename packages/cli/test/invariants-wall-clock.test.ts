// A test that compares elapsed time with a number goes through packages/core/test/timing.ts
// (skipTiming, budget, fastest), so that Stryker, coverage and slow runners do not fail it (#200).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const ALLOWED: Record<string, string> = {
  "packages/cli/test/process.test.ts":
    "a lower bound (the 5 s lock wait ran in full): a slow runner only makes the wait longer",
  "packages/cli/test/spawn-timeout.test.ts":
    "a ceiling of 10 s on a child killed after 300 ms: it proves the kill happened, the margin is 30 times",
  "packages/mcp/test/server.test.ts":
    "bounds a command that ignores SIGTERM by the server's own kill delay plus 3 s: it proves the kill happened",
};

const testFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name === "node_modules" || e.name.startsWith("fixtures")
      ? []
      : e.isDirectory()
        ? testFiles(join(dir, e.name))
        : e.name.endsWith(".test.ts")
          ? [join(dir, e.name)]
          : [],
  );

const roots = (kind: "packages" | "tools") =>
  readdirSync(join(ROOT, kind)).map((n) => join(ROOT, kind, n, "test"));

const allTests = () =>
  [...roots("packages"), ...roots("tools")].flatMap((d) => {
    try {
      return testFiles(d);
    } catch {
      return [];
    }
  });

const CLOCK = String.raw`(?:Date|performance)\.now\(\)`;

const measuresElapsed = (src: string) =>
  [...src.matchAll(new RegExp(String.raw`\b(\w+)\s*=\s*${CLOCK}`, "g"))].some(
    (m) => new RegExp(String.raw`${CLOCK}\s*-\s*${m[1]}\b`).test(src),
  );

const usesTimingHelpers = (src: string) =>
  /from "[./]+(?:\/core)?\/(?:core\/)?test\/timing\.ts"|from "\.\/timing\.ts"/.test(
    src,
  );

describe("wall-clock assertions go through the shared timing helpers", () => {
  it("the scan finds the test files", () => {
    expect(allTests().length).toBeGreaterThan(100);
  });

  it("recognises an elapsed-time measure and the helpers' import", () => {
    expect(
      measuresElapsed("const t = Date.now();\nexpect(Date.now() - t).toBe(1)"),
    ).toBe(true);
    expect(
      measuresElapsed(
        "const t0 = performance.now(); x(performance.now() - t0)",
      ),
    ).toBe(true);
    expect(measuresElapsed("new Date(Date.now() - ageMs)")).toBe(false);
    expect(usesTimingHelpers('import { budget } from "./timing.ts";')).toBe(
      true,
    );
    expect(
      usesTimingHelpers('import { budget } from "../../core/test/timing.ts";'),
    ).toBe(true);
    expect(usesTimingHelpers('import { SLOW } from "./slow.ts";')).toBe(false);
  });

  it("no test file measures elapsed time without the helpers, unless listed with a reason", () => {
    const unguarded = allTests()
      .map((f) => relative(ROOT, f))
      .filter((rel) => {
        const src = readFileSync(join(ROOT, rel), "utf8");
        return (
          rel !== "packages/core/test/timing.ts" &&
          measuresElapsed(src) &&
          !usesTimingHelpers(src)
        );
      });
    expect(
      unguarded.filter((f) => !(f in ALLOWED)),
      "use skipTiming, budget and fastest from packages/core/test/timing.ts, or list the file in ALLOWED with a reason",
    ).toEqual([]);
    expect(
      Object.keys(ALLOWED).filter((f) => !unguarded.includes(f)),
      "an ALLOWED entry that no longer needs it",
    ).toEqual([]);
  });
});
