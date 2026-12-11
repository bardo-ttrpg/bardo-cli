// Every outcome a command prints goes through protect (src/boundary.ts) and is written by
// src/output.ts. Biome's noConsole refuses console.*; this scan covers the direct writes to
// process.stdout and process.stderr, which only output.ts (the gate) and main.ts (its own
// usage and internal errors, which hold no campaign text) may make.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "../src");
const MAY_WRITE = new Set(["output.ts", "main.ts"]);
const WRITE = /\bprocess\.(stdout|stderr)\b/;

const sources = (dir = SRC): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : e.name.endsWith(".ts")
        ? [join(dir, e.name)]
        : [],
  );

/** The source files that write to stdout or stderr without being the output gate. */
export const strayWriters = (files: Record<string, string>) =>
  Object.entries(files)
    .filter(([name, text]) => !MAY_WRITE.has(name) && WRITE.test(text))
    .map(([name]) => name);

describe("the output gate", () => {
  it("finds the sources and the two files that write", () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(30);
    for (const name of MAY_WRITE)
      expect(readFileSync(join(SRC, name), "utf8")).toMatch(WRITE);
  });

  it("refuses a planted write", () => {
    expect(strayWriters({ "roll.ts": "process.stdout.write(text)" })).toEqual([
      "roll.ts",
    ]);
    expect(strayWriters({ "output.ts": "process.stdout.write(text)" })).toEqual(
      [],
    );
  });

  it("only output.ts and main.ts write to stdout or stderr: print through src/output.ts, which redacts for the viewer", () => {
    const files = Object.fromEntries(
      sources().map((f) => [relative(SRC, f), readFileSync(f, "utf8")]),
    );
    expect(
      strayWriters(files),
      "Print through src/output.ts, after protect (src/boundary.ts) redacted the outcome for the viewer. Never add a file to MAY_WRITE to make this pass.",
    ).toEqual([]);
  });
});
