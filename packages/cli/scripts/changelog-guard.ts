// A pull request leaves CHANGELOG.md alone (AGENTS.md): its note goes in changes/<branch>.md, and
// `pnpm changelog` folds the notes in at release. ci.yml's `changes` job runs this on pull requests:
//   BASE=<sha> HEAD=<sha> BODY=<the pull request's description> node scripts/changelog-guard.ts
// It compares the `## [Unreleased]` section at the merge base with the one at HEAD and fails when
// the section changed, with two exceptions:
//  - the release's own pull request, which leaves the section empty (the notes now sit under the
//    new version's heading);
//  - a correction in place: a line already under [Unreleased] made wrong by the change. The
//    description then holds a line `CHANGELOG-CORRECTION: <what was wrong>`, and the section may
//    not gain a line.

import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";

export const MARKER = /^CHANGELOG-CORRECTION: \S/m;

/** The non-blank lines under `## [Unreleased]`, up to the next version heading. */
export const unreleasedLines = (changelog: string): string[] => {
  const lines = changelog.replace(/\r\n/g, "\n").split("\n");
  const at = lines.indexOf("## [Unreleased]");
  if (at < 0) return [];
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((l) => l.startsWith("## [") || l.startsWith("["));
  return (end < 0 ? rest : rest.slice(0, end)).filter((l) => l.trim() !== "");
};

/** Why the change to CHANGELOG.md is refused, or null when it passes. */
export const changelogProblem = (
  base: string,
  head: string,
  body: string,
): string | null => {
  const before = unreleasedLines(base);
  const after = unreleasedLines(head);
  if (after.length === 0 || after.join("\n") === before.join("\n")) return null;
  if (MARKER.test(body)) {
    return after.length > before.length
      ? "CHANGELOG-CORRECTION corrects a line in place and adds none: put the new lines in changes/<branch>.md."
      : null;
  }
  return "A pull request does not edit `## [Unreleased]` in CHANGELOG.md: put the note in changes/<branch>.md (any / in the branch's name made a -); `pnpm changelog` folds it in at release. To correct a line already there that this change made wrong, correct it in place and add a line `CHANGELOG-CORRECTION: <what was wrong>` to the pull request's description.";
};

const show = (rev: string) =>
  execFileSync("git", ["show", `${rev}:CHANGELOG.md`], { encoding: "utf8" });

/** The real path of the script node was started with; null when there is none to resolve. */
const started = () => {
  try {
    return realpathSync(process.argv[1] ?? "");
  } catch {
    return null;
  }
};

if (started() === import.meta.filename) {
  const { BASE = "", HEAD = "", BODY = "" } = process.env;
  const mergeBase = execFileSync("git", ["merge-base", BASE, HEAD], {
    encoding: "utf8",
  }).trim();
  const why = changelogProblem(show(mergeBase), show(HEAD), BODY);
  console.log(
    why ??
      "CHANGELOG.md: [Unreleased] is as it was, the release's, or a marked correction",
  );
  if (why) process.exitCode = 1;
}
