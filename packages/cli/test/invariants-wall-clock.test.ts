// A test that compares elapsed time with a number goes through packages/core/test/timing.ts
// (skipTiming, budget, fastest), so that Stryker, coverage and slow runners do not fail it (#200).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A line that measures elapsed time and is not an upper bound to guard, by file and line. */
const ALLOWED: Record<string, string> = {
  "packages/cli/test/world-scale.test.ts: return { r, ms: performance.now() - t0 };":
    "a helper that returns the time: the assertions on it, further down the file, use budget",
  "packages/cli/test/process.test.ts: expect(Date.now() - started).toBeGreaterThan(4000); // the full 5 s wait":
    "a lower bound (the 5 s lock wait ran in full): a slow runner only makes the wait longer",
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

const CLOCK = String.raw`(?:(?:Date|performance)\.now\(\)|process\.hrtime\.bigint\(\)|new Date\(\)\.getTime\(\))`;
const HRTIME = String.raw`process\.hrtime\(`;
const GUARD = /\b(?:budget|fastest|skipTiming)\b/;
const WINDOW = 45;

const dotted = (name: string) => name.replaceAll(".", String.raw`\.`);

/** The lines that subtract an earlier clock reading from a later one. */
const deltaLines = (src: string) => {
  const names = [
    ...src.matchAll(new RegExp(String.raw`([\w.]+)\s*=\s*${CLOCK}`, "g")),
  ].map((m) => dotted(m[1] ?? ""));
  const hr = [
    ...src.matchAll(new RegExp(String.raw`([\w.]+)\s*=\s*${HRTIME}\s*\)`, "g")),
  ].map((m) => dotted(m[1] ?? ""));
  const delta = new RegExp(
    [
      ...names.map((n) => String.raw`${CLOCK}\s*-\s*${n}(?![\w.])`),
      ...hr.map((n) => String.raw`${HRTIME}\s*${n}\s*\)`),
    ].join("|") || "(?!)",
  );
  return src
    .split("\n")
    .map((line, i) => ({ line: line.trim(), i }))
    .filter(({ line }) => delta.test(line));
};

/** The elapsed-time lines with no budget, fastest or skipTiming within the lines after them. */
const unguardedLines = (src: string) => {
  const lines = src.split("\n");
  return deltaLines(src)
    .filter(
      ({ i }) =>
        !GUARD.test(
          lines
            .slice(i, i + WINDOW)
            .join("\n")
            .replace(/(^|\s)\/\/.*|\/\*[\s\S]*?\*\//g, ""),
        ),
    )
    .map(({ line }) => line);
};

describe("wall-clock assertions go through the shared timing helpers", () => {
  it("the scan finds the test files", () => {
    expect(allTests().length).toBeGreaterThan(100);
  });

  it("recognises each way of measuring elapsed time", () => {
    for (const src of [
      "const t = Date.now();\nexpect(Date.now() - t).toBe(1)",
      "const t0 = performance.now(); x(performance.now() - t0)",
      "o.t = Date.now();\nx(Date.now() - o.t)",
      "this.start = Date.now();\nx(Date.now() - this.start)",
      "const s = process.hrtime.bigint();\nx(process.hrtime.bigint() - s)",
      "const s = process.hrtime();\nx(process.hrtime(s))",
      "const s = new Date().getTime();\nx(new Date().getTime() - s)",
    ])
      expect(unguardedLines(src), src).toHaveLength(1);
    expect(unguardedLines("new Date(Date.now() - ageMs)")).toEqual([]);
    // a comment that names a helper guards nothing
    expect(
      unguardedLines("const t = Date.now();\nx(Date.now() - t); // budget"),
    ).toHaveLength(1);
  });

  it("a helper guards only the assertion near it", () => {
    const guarded =
      "const t = Date.now();\nx(Date.now() - t).toBeLessThan(budget(5));";
    expect(unguardedLines(guarded)).toEqual([]);
    const far = `${guarded}\n${"\n".repeat(WINDOW)}const u = Date.now();\nx(Date.now() - u);`;
    expect(unguardedLines(far)).toEqual(["x(Date.now() - u);"]);
  });

  it("no test measures elapsed time without the helpers, unless listed with a reason", () => {
    const unguarded = allTests().flatMap((f) => {
      const rel = relative(ROOT, f).replaceAll(sep, "/");
      if (rel === "packages/core/test/timing.ts") return [];
      return unguardedLines(readFileSync(f, "utf8")).map(
        (line) => `${rel}: ${line}`,
      );
    });
    expect(
      unguarded.filter((f) => !(f in ALLOWED)),
      "use skipTiming, budget and fastest from packages/core/test/timing.ts, or list the line in ALLOWED with a reason",
    ).toEqual([]);
    expect(
      Object.keys(ALLOWED).filter((f) => !unguarded.includes(f)),
      "an ALLOWED entry that no longer needs it",
    ).toEqual([]);
  });
});
