// A pull request leaves CHANGELOG.md alone (AGENTS.md): its note goes in changes/<branch>.md, and
// `pnpm changelog` folds the notes in at release. ci.yml's `changes` job runs this on pull requests:
//   BASE=<sha> HEAD=<sha> BODY=<the pull request's description> node scripts/changelog-guard.ts
// It compares the `## [Unreleased]` section at the merge base with the one at HEAD and fails when
// the section changed, with two exceptions:
//  - the release's own pull request: the section is empty and the file gains a `## [x.y.z] – date`
//    heading (what `pnpm release` writes, the notes now under it);
//  - a correction in place: a line already under [Unreleased] made wrong by the change. The
//    description then holds a line `CHANGELOG-CORRECTION: <what was wrong>`, and each place it
//    changes may not add more lines than it removes.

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

/** The `## [x.y.z]` headings: a release's own change adds one. */
export const releaseHeadings = (changelog: string): string[] =>
  changelog
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => /^## \[\d+\.\d+\.\d+\] – \d{4}-\d{2}-\d{2}\s*$/.test(l));

/**
 * Whether `after` adds more lines than it removes at any one place: its changes are the hunks
 * between the lines the two share (their longest common subsequence), and a hunk that edits a
 * line removes one and adds one, so an edit or a deletion passes and an insertion, or a line
 * moved to another place, does not.
 */
export const addsBeyondEdits = (
  before: readonly string[],
  after: readonly string[],
): boolean => {
  const n = before.length;
  const m = after.length;
  const lcs = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  const at = (i: number, j: number) => lcs[i]?.[j] ?? 0;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      (lcs[i] as number[])[j] =
        before[i] === after[j]
          ? at(i + 1, j + 1) + 1
          : Math.max(at(i + 1, j), at(i, j + 1));
  let i = 0;
  let j = 0;
  let removed = 0;
  let added = 0;
  while (i < n || j < m) {
    if (i < n && j < m && before[i] === after[j]) {
      if (added > removed) return true;
      removed = added = 0;
      i++;
      j++;
    } else if (j >= m || (i < n && at(i + 1, j) >= at(i, j + 1))) {
      removed++;
      i++;
    } else {
      added++;
      j++;
    }
  }
  return added > removed;
};

/** Why the change to CHANGELOG.md is refused, or null when it passes. */
export const changelogProblem = (
  base: string,
  head: string,
  body: string,
): string | null => {
  const baseHeads = new Set(releaseHeadings(base));
  const before = unreleasedLines(base);
  const after = unreleasedLines(head);
  if (after.join("\n") === before.join("\n")) return null;
  if (
    after.length === 0 &&
    releaseHeadings(head).some((h) => !baseHeads.has(h))
  )
    return null;
  if (MARKER.test(body)) {
    return addsBeyondEdits(before, after)
      ? "CHANGELOG-CORRECTION edits or deletes a line in place and adds none: put the new lines in changes/<branch>.md."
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
