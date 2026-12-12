import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";
import base from "./vitest.config.ts";

// The vitest config Stryker runs (mutation.yml): the test files that exercise the one file the job
// mutates, from packages/cli/scripts/mutation-tests.json, so the dry run is minutes, not the whole
// suite's hours. A file with no entry (core's, whose tests import it) keeps the full include.
const file = process.env.BARDO_MUTATION_FILE;
const tests: Record<string, string[]> = JSON.parse(
  readFileSync(
    new URL("./packages/cli/scripts/mutation-tests.json", import.meta.url),
    "utf8",
  ),
);
const include = file === undefined ? undefined : tests[file];

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    globalSetup: [],
    ...(include === undefined ? {} : { include }),
  },
});
