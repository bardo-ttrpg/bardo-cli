// `pnpm coverage:all`: one coverage report of the code the tests run, in their own processes and
// in the bardo processes they start (the test bin, packages/cli/dist-test/), mapped to
// packages/*/src. Every process writes its raw V8 coverage to coverage/all/tmp; c8 merges it and
// maps the bundle back through its source maps (tools/coverage-report.ts). The test bundle is
// built whole for the run, and as usual again after it. The test files run on Node's type
// stripping, not Vite's module runner, so their raw coverage is of the .ts files as written.
// Arguments go to vitest (`pnpm coverage:all --maxWorkers=3`). The report is in
// coverage/all/index.html.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { ROOT, report } from "./coverage-report.ts";

const OUT = join(ROOT, "coverage/all");
const RAW = join(OUT, "tmp");
const CLI = join(ROOT, "packages/cli");
const require = createRequire(import.meta.url);

const build = (coverage: boolean) => {
  const { BARDO_COVERAGE: _, ...env } = process.env;
  const built = spawnSync(
    process.execPath,
    [createRequire(join(CLI, "package.json")).resolve("tsdown/run")],
    {
      cwd: CLI,
      stdio: "inherit",
      env: coverage ? { ...env, BARDO_COVERAGE: "1" } : env,
    },
  );
  if (built.status !== 0) throw new Error("The CLI did not build.");
};

// Ctrl-C reaches the children too: let them end, so the finally below still cleans up and
// builds the test bundle as usual again
process.on("SIGINT", () => {
  process.exitCode = 130;
});
rmSync(OUT, { recursive: true, force: true });
mkdirSync(RAW, { recursive: true });
try {
  build(true);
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
  if (tests.signal !== null) process.exitCode = 130;
  else {
    const reported = report(RAW, OUT, ["text-summary", "html"]);
    // a report that fails or is killed leaves a status other than 0, or none
    process.exitCode = (tests.status ?? 1) || (reported.status ?? 1);
  }
} finally {
  // the raw coverage runs to gigabytes, one file per process
  rmSync(RAW, { recursive: true, force: true, maxRetries: 5 });
  build(false);
}
