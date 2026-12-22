// Whether a change runs CI's tests: ci.yml's `changes` job pipes it the changed paths, one a line,
// and it prints `code=true` or `code=false` for GITHUB_OUTPUT. node scripts/ci-paths.ts < paths
// With --gate it is ci-ok, the check a merge requires: it reads the jobs' results from CHANGES,
// CODE and RESULTS and fails unless the tests ran and passed, or no path called for them. The
// macOS jobs run on pull requests only and the Windows properties on pushes to main only: on a push
// (EVENT is "push") a skipped check-macos (MACOS) is accepted, on a pull request a skipped
// check-windows-properties (WINDOWS); otherwise a skip fails like any job skipped though code
// changed.
//
// Documentation alone runs nothing. The list takes every path, drops the documentation, then takes
// back what a test or the build reads: the root .md files the pack, readme and link tests read, the
// SKILL.md gen:skill writes (skills/ and plugins/), docs/perception.md (beliefs-refused-keys.test.ts), docs/campaigns.md (readme.test.ts), docs/agents.md (distribution.test.ts), the example
// campaigns, the test fixtures and the change notes changelog.test.ts checks. .github/FUNDING.yml
// is read by pack.test.ts, and the root LICENSE by distribution.test.ts, so neither is dropped.
// The last pattern that matches a path wins, as in a workflow's `paths`.

import { readFileSync, realpathSync } from "node:fs";

export const PATHS = [
  "**",
  "!**/*.md",
  "!docs/**",
  "!.github/ISSUE_TEMPLATE/**",
  "README.md",
  "AGENTS.md",
  "CHANGELOG.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "skills/**",
  "plugins/**",
  "docs/perception.md",
  "docs/campaigns.md",
  "docs/agents.md",
  "examples/**",
  "packages/**",
  "changes/**",
];

const patternOf = (glob: string) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*\/|\*\*|\*/g, (w) =>
        w === "**/" ? "(?:.*/)?" : w === "**" ? ".*" : "[^/]*",
      )}$`,
  );

export const runsFor = (path: string) => {
  let runs = false;
  for (const raw of PATHS) {
    const drop = raw.startsWith("!");
    if (patternOf(drop ? raw.slice(1) : raw).test(path)) runs = !drop;
  }
  return runs;
};

/**
 * Why ci-ok fails, or null when it passes: the changes job answered true or false, and every job
 * passed, or was skipped because it answered false. A job skipped though code changed, failed,
 * cancelled or timed out fails it, and so does a changes job that failed or lost its answer. The
 * one exception to a skip: each event leaves one job out by design, the macOS job on a push (its
 * own result, `macos`) and the Windows properties on a pull request (`windows`), so that one
 * skipped result is set aside; a failed or cancelled one still fails, and so does a skipped one on
 * any other event or when its result was not given.
 */
/** What the gate prints when ci-ok passes: the ci-ok step passes on these words alone. */
export const GATE_PASSED = "ci-ok: every job passed, or no path called for it";

export const gateFailure = (
  changes: string,
  code: string,
  results: readonly string[],
  event = "",
  macos = "",
  windows = "",
): string | null => {
  if (changes !== "success" || (code !== "true" && code !== "false"))
    return `the changes job ended ${changes || "unrun"} with code "${code}"`;
  if (results.length === 0) return "no job results reached the gate";
  const rest = [...results];
  const leftOut =
    event === "push" ? macos : event === "pull_request" ? windows : "";
  if (leftOut === "skipped") {
    const at = rest.indexOf("skipped");
    if (at >= 0) rest.splice(at, 1);
  }
  for (const r of rest) {
    if (r === "success" || (r === "skipped" && code === "false")) continue;
    return r === "skipped"
      ? "a job was skipped though the change runs the tests"
      : `a job ended ${r}`;
  }
  return null;
};

/** The real path of the script node was started with; null when there is none to resolve. */
const started = () => {
  try {
    return realpathSync(process.argv[1] ?? "");
  } catch {
    return null;
  }
};

// run directly, also through a link (import.meta.filename is the real path)
if (started() === import.meta.filename) {
  if (process.argv[2] === "--gate") {
    const {
      CHANGES = "",
      CODE = "",
      RESULTS = "",
      EVENT = "",
      MACOS = "",
      WINDOWS = "",
    } = process.env;
    const why = gateFailure(
      CHANGES,
      CODE,
      RESULTS.split(" ").filter(Boolean),
      EVENT,
      MACOS,
      WINDOWS,
    );
    console.log(why ?? GATE_PASSED);
    if (why) process.exitCode = 1;
  } else {
    const paths = readFileSync(0, "utf8").split("\n").filter(Boolean);
    console.log(`code=${paths.some(runsFor)}`);
  }
}
