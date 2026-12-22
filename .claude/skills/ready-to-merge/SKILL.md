---
name: ready-to-merge
description: Take a bardo-cli pull request from draft to merged: CI, re-runs, the fresh-session review and what the description must name. Use when a pull request is ready for review or merge.
---

# Ready to merge

1. Bring the branch up to date by merging `main` into it (never rebase or force-push).
2. Run `pnpm check` locally before the last push.
3. Wait for CI with `gh pr checks --watch` or `gh run watch`, never a sleep loop.
4. `ci-ok` must pass: every job passed, or was skipped because only documentation changed. Two skips are by design: `check-windows-properties` on a pull request, and `check-macos` on a push to `main`. Re-run a failure GitHub caused (a runner that never started, a cancelled job); never merge around one. A real failure gets a fix and a new push.
5. Check the description names each pin (see `AGENTS.md`, Rules), any `CHANGELOG-CORRECTION:` line, and the change note in `changes/` when one is needed.
6. Have a fresh session, with no memory of writing the change, review it (`bardo-dev:reviewer`). Each finding is run, and reported with the command, its output and the expected output.
7. Merge only when steps 4 to 6 hold. Never push a tag or publish a release: the owner does that.
