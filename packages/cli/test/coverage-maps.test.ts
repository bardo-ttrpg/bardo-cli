// `pnpm coverage:all` (tools/coverage-all.ts) maps the code the process tests run back to
// packages/*/src through the test bundle's source maps (#61). The bundle must not name them: Node
// would then copy the 8 MB map into the coverage file of every bardo process a test starts.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hasBin } from "./helpers.ts";

const read = (file: string) =>
  readFileSync(new URL(`../dist-test/${file}`, import.meta.url), "utf8");

describe.skipIf(!hasBin())("the test bundle", () => {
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
});
