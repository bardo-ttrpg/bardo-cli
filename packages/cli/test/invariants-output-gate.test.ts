// Every outcome a command prints goes through protect (src/boundary.ts) and is written by
// src/output.ts. Only output.ts (the gate) and main.ts (its own usage and internal errors, which
// hold no campaign text) may touch the console, stdout or stderr. Biome's noConsole refuses
// console.*; this scan also refuses the forms it misses: destructuring, process["stdout"], an
// import of node:process and writeSync(1 or 2, ...).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "../src");
const MAY_WRITE = new Set(["output.ts", "main.ts"]);
/** Every way to reach the console, stdout or stderr that the scan knows, outside comments. */
const WRITE = [
  /\bconsole\b/,
  /\bprocess\s*(?:\.\s*|\[\s*["'`])(?:stdout|stderr)\b/,
  /\b(?:stdout|stderr)\b[^;=]*\}\s*=\s*process\b/,
  /from\s*["'](?:node:)?process["']/,
  /\bwriteSync\(\s*[12]\b/,
];
const code = (text: string) =>
  text
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join("\n");
const writes = (text: string) => WRITE.some((re) => re.test(code(text)));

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
    .filter(([name, text]) => !MAY_WRITE.has(name) && writes(text))
    .map(([name]) => name);

describe("the output gate", () => {
  it("finds the sources and the two files that write", () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(30);
    for (const name of MAY_WRITE)
      expect(writes(readFileSync(join(SRC, name), "utf8"))).toBe(true);
  });

  it("refuses each planted way to write", () => {
    for (const text of [
      "process.stdout.write(text)",
      "process.stderr.write(text)",
      'process["stdout"].write(text)',
      "const { stdout } = process;",
      "const { log } = console;",
      "console.log(text)",
      'import { stdout } from "node:process";',
      'import process from "process";',
      "writeSync(1, text);",
      "fs.writeSync( 2, text);",
    ])
      expect(strayWriters({ "roll.ts": text }), text).toEqual(["roll.ts"]);
    expect(strayWriters({ "output.ts": "process.stdout.write(text)" })).toEqual(
      [],
    );
    expect(
      strayWriters({
        "roll.ts": "// process.stdout\n * console\nwriteSync(fd, bytes, 0);",
      }),
    ).toEqual([]);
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
