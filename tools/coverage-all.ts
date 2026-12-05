// `pnpm coverage:all`: one coverage report of the code the tests run, in their own processes and
// in the bardo processes they start (the test bin, packages/cli/dist-test/), mapped to
// packages/*/src. Every process writes its raw V8 coverage to coverage/all/tmp; c8 merges it and
// maps the bundle back through its source maps. The test files run on Node's type stripping, not
// Vite's module runner, so their raw coverage is of the .ts files as written. Arguments go to
// vitest (`pnpm coverage:all --maxWorkers=3`). The report is in coverage/all/index.html.
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "coverage/all");
const RAW = join(OUT, "tmp");
const TEST_BIN = join(ROOT, "packages/cli/dist-test");
const require = createRequire(import.meta.url);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(RAW, { recursive: true });

const tests = spawnSync(
  process.execPath,
  [
    join(dirname(require.resolve("vitest/package.json")), "vitest.mjs"),
    "run",
    "--experimental.viteModuleRunner=false",
    ...process.argv.slice(2),
  ],
  {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, NODE_V8_COVERAGE: RAW, BARDO_COVERAGE: "1" },
  },
);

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
  join(RAW, "source-maps.json"),
  JSON.stringify({ result: [], "source-map-cache": Object.fromEntries(maps) }),
);

const report = spawnSync(
  process.execPath,
  [
    require.resolve("c8/bin/c8.js"),
    "report",
    `--temp-directory=${RAW}`,
    `--reports-dir=${OUT}`,
    "--reporter=text-summary",
    "--reporter=html",
    "--all",
    "--include=packages/*/src/**",
    "--exclude-after-remap",
    "--merge-async",
  ],
  { cwd: ROOT, stdio: "inherit" },
);

// the raw coverage runs to gigabytes, one file per process
rmSync(RAW, { recursive: true, force: true });
process.exitCode = tests.status || report.status || 0;
