// `pnpm coverage:all` (tools/coverage-all.ts) maps the code the process tests run back to
// packages/*/src through the test bundle's source maps (#61). The bundle must not name them: Node
// would then copy the 8 MB map into the coverage file of every bardo process a test starts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, report } from "../../../tools/coverage-report.ts";
import {
  BIN,
  cleanup,
  noBinUnderStryker,
  spawnBounded,
  tempDir,
} from "./helpers.ts";
import { SLOW } from "./slow.ts";

const read = (file: string) =>
  readFileSync(new URL(`../dist-test/${file}`, import.meta.url), "utf8");

describe.skipIf(noBinUnderStryker)("the test bundle", () => {
  it("has source maps back to packages/*/src, which it does not name", () => {
    for (const [bundle, source] of [
      ["main.mjs", "../../core/src/guards.ts"],
      ["main.mjs", "../src/main.ts"],
      ["bardo.mjs", "../src/bin.ts"],
    ] as const) {
      expect(JSON.parse(read(`${bundle}.map`)).sources).toContain(source);
      expect(read(bundle)).not.toContain("sourceMappingURL");
    }
  });

  it("maps a bardo process's coverage back to the source: the lines it ran, and not the rest", () => {
    const raw = tempDir();
    try {
      const help = spawnBounded(process.execPath, [BIN, "--help"], {
        env: { ...process.env, NODE_V8_COVERAGE: raw },
      });
      expect(help.status, help.stderr).toBe(0);
      expect(
        report(raw, join(raw, "report"), ["json"], 60_000 * SLOW).status,
      ).toBe(0);
      const file = join(ROOT, "packages/cli/src/main.ts");
      const coverage = JSON.parse(
        readFileSync(join(raw, "report/coverage-final.json"), "utf8"),
      )[file];
      const lines = readFileSync(file, "utf8").split("\n");
      const hits = (text: string) => {
        const line = lines.findIndex((l) => l.includes(text)) + 1;
        return Object.entries(
          coverage.statementMap as Record<string, { start: { line: number } }>,
        )
          .filter(([, at]) => at.start.line === line)
          .map(([id]) => coverage.s[id]);
      };
      expect(hits("if (Exit.isSuccess(exit)) return;")).toEqual([1]);
      expect(hits("process.exitCode = EXIT_CODES.internal;")).toEqual([0]);
    } finally {
      cleanup(raw);
    }
  });
});
