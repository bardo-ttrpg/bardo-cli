// engines allows Node 22.0, but the type check knows the APIs of @types/node's minor (22.20), so
// it passes a builtin export added in 22.1 to 22.20. The bundles keep a named builtin import as
// it is written (`import { globSync } from "node:fs"`), and ESM resolves named imports when the
// module loads: on Node 22.0 a missing export is a SyntaxError before anything runs. CI's
// oldest-node job loads both bundles on 22.0.0, so it catches such an export on every path, not
// only the ones it plays, as long as Bardo's own code names what it takes from a builtin. A
// namespace or default import (`fs.globSync`) would be looked up only when that line runs.
// Not covered: globals and members of values (`process.*`, `import.meta.*`, `URL.parse`), and
// the dependencies' own imports.
import { readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PACKAGES = fileURLToPath(new URL("../../", import.meta.url));
const builtin = new Set(builtinModules);
const isBuiltin = (spec: string) =>
  spec.startsWith("node:") || builtin.has(spec.split("/")[0] ?? spec);

/** Each `import … from "<builtin>"` (or export … from, import(), require()) that is not named. */
const unnamedBuiltins = (text: string) => {
  const found: string[] = [];
  for (const m of text.matchAll(
    /\b(import|export)\s+([^;'"]*?)\s*from\s*["']([^"']+)["']/g,
  )) {
    const [all, , clause = "", spec = ""] = m;
    if (isBuiltin(spec) && !/^(type\s+)?\{[^}]*\}$/.test(clause))
      found.push(all);
  }
  for (const m of text.matchAll(
    /\b(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/g,
  ))
    if (isBuiltin(m[1] ?? "")) found.push(m[0]);
  return found;
};

const sources = ["cli", "mcp", "core"].flatMap((pkg) =>
  readdirSync(join(PACKAGES, pkg, "src"), { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => join(pkg, "src", f)),
);

describe("Node builtins in Bardo's own code", () => {
  it("are imported by name, so loading on Node 22.0 fails on one it lacks", () => {
    expect(sources.length).toBeGreaterThan(50);
    const unnamed = sources.flatMap((f) =>
      unnamedBuiltins(readFileSync(join(PACKAGES, f), "utf8")).map(
        (i) => `${f}: ${i}`,
      ),
    );
    // the bin turns on the compile cache (Node 22.1) where there is one, and uses nothing else
    expect(unnamed).toEqual([
      `${join("cli", "src", "bin.ts")}: import module from "node:module"`,
    ]);
    const bin = readFileSync(join(PACKAGES, "cli/src/bin.ts"), "utf8");
    expect(bin.match(/\bmodule\b(?!")\S*/g)).toEqual([
      "module",
      "module.enableCompileCache?.(join(homedir(),",
    ]);
  });

  it("finds every way to take a builtin without naming what it takes", () => {
    expect(
      unnamedBuiltins(
        [
          'import * as fs from "node:fs";',
          'import fs2 from "fs";',
          'import fs3, { readFileSync } from "node:fs";',
          'export * from "node:path";',
          'const os = await import("node:os");',
          'const cp = require("child_process");',
          'import { readFileSync as read } from "node:fs";',
          'import type { Stats } from "node:fs";',
          'import {\n  existsSync,\n  statSync,\n} from "node:fs";',
          'import { z } from "zod";',
          'import fsx from "fs-extra";',
        ].join("\n"),
      ),
    ).toEqual([
      'import * as fs from "node:fs"',
      'import fs2 from "fs"',
      'import fs3, { readFileSync } from "node:fs"',
      'export * from "node:path"',
      'import("node:os")',
      'require("child_process")',
    ]);
  });
});
