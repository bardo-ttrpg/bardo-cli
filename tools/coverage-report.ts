// The c8 half of `pnpm coverage:all` (tools/coverage-all.ts): merges the raw V8 coverage of every
// process in `raw` into one report in `out`, with the test bundle mapped back to packages/*/src.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const TEST_BIN = join(ROOT, "packages/cli/dist-test");

export const report = (
  raw: string,
  out: string,
  reporters: readonly string[],
  timeout?: number,
) => {
  // The test bundle does not name its source maps, so c8 takes them from a coverage file's
  // source-map-cache, the form Node writes them in. Their sources are made absolute: c8 matches
  // --include against them as they are, and a relative one matches nothing, which reports every
  // line of the bundle as run.
  const maps = readdirSync(TEST_BIN)
    .filter((file) => file.endsWith(".map"))
    .map((file) => {
      const data = JSON.parse(readFileSync(join(TEST_BIN, file), "utf8"));
      data.sources = data.sources.map((source: string) =>
        resolve(TEST_BIN, source),
      );
      return [
        pathToFileURL(join(TEST_BIN, file.slice(0, -".map".length))).href,
        { data },
      ];
    });
  writeFileSync(
    join(raw, "source-maps.json"),
    JSON.stringify({
      result: [],
      "source-map-cache": Object.fromEntries(maps),
    }),
  );
  return spawnSync(
    process.execPath,
    [
      createRequire(import.meta.url).resolve("c8/bin/c8.js"),
      "report",
      `--temp-directory=${raw}`,
      `--reports-dir=${out}`,
      ...reporters.map((r) => `--reporter=${r}`),
      "--all",
      "--include=packages/*/src/**",
      "--exclude-after-remap",
      "--merge-async",
    ],
    { cwd: ROOT, stdio: "inherit", timeout },
  );
};
