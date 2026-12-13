import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";
import { mutationOverrides } from "./packages/cli/scripts/mutation-tests.ts";
import base from "./vitest.config.ts";

// The vitest config Stryker runs (mutation.yml): the test files that exercise the one file the job
// mutates, from packages/cli/scripts/mutation-tests.json, so the dry run is minutes, not the whole
// suite's hours. A core file with no entry (its tests import it) keeps the full include.
const tests: Record<string, string[]> = JSON.parse(
  readFileSync(
    new URL("./packages/cli/scripts/mutation-tests.json", import.meta.url),
    "utf8",
  ),
);

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    ...mutationOverrides(process.env.BARDO_MUTATION_FILE, tests),
  },
});
