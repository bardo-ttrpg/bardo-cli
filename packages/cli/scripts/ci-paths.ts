// Whether a change runs CI's tests: ci.yml's `changes` job pipes it the changed paths, one a line,
// and it prints `code=true` or `code=false` for GITHUB_OUTPUT. node scripts/ci-paths.ts < paths
//
// Documentation alone runs nothing. The list takes every path, drops the documentation, then takes
// back what a test or the build reads: the root .md files the pack, readme and link tests read, the
// SKILL.md gen:skill writes, docs/perception.md (m12-leftovers.test.ts), the example campaigns, the
// test fixtures and the change notes changelog.test.ts checks. .github/FUNDING.yml is read by pack.test.ts, so it is not dropped. The last
// pattern that matches a path wins, as in a workflow's `paths`.

import { readFileSync } from "node:fs";

export const PATHS = [
  "**",
  "!**/*.md",
  "!docs/**",
  "!.github/ISSUE_TEMPLATE/**",
  "!LICENSE",
  "README.md",
  "AGENTS.md",
  "CHANGELOG.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "skills/**",
  "docs/perception.md",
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

if (process.argv[1] === import.meta.filename) {
  const paths = readFileSync(0, "utf8").split("\n").filter(Boolean);
  console.log(`code=${paths.some(runsFor)}`);
}
