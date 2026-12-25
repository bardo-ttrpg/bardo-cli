# Brief for an implementer of bardo-cli issues

You fix one or more GitHub issues in bardo-ttrpg/bardo-cli. The main session gave you the issue numbers, a branch name and a worktree name. Read this whole file first and re-read it whenever unsure.

## Set up

1. `git -C ~/projects/bardo-cli fetch -q && git -C ~/projects/bardo-cli worktree add -b <branch> ~/projects/.worktrees/bardo-cli/<name> origin/main`
2. `cd ~/projects/.worktrees/bardo-cli/<name> && pnpm install --frozen-lockfile --offline`
3. Read `AGENTS.md` (root), the `AGENTS.md` of every package you touch, and the issues, body and comments: `gh issue view <n> -R bardo-ttrpg/bardo-cli --json number,title,body,labels,comments`.
4. Use the `bardo-dev` skills that fit (`tdd`, `diagnosing-bugs`, `codebase-design`, `unslop`). The model cannot invoke `typescript-best-practices`, `no-comments`, `refactoring` or `effect-type-safety`: read their `SKILL.md` instead (`.claude/skills/effect-type-safety/SKILL.md`; the others under `~/.claude/plugins/cache/bardo-agent-skills/bardo-dev/*/skills/`).

## Rules

- Work ONLY in your worktree. Never touch ~/projects/bardo-cli (the main clone) except the `worktree add` above. Never push to main, never force-push, never rewrite history, never tag or release, never change repo settings.
- Verify each claim of the issue against the code before acting on it; an issue can be wrong. If a part is wrong or needs a product decision you cannot make, say so in your report rather than inventing scope.
- Follow AGENTS.md: shortest correct diff, tests for every change (a test that fails before the fix: prove it by restoring the old source), property tests where an invariant matters, a change note in `changes/<branch with / made ->.md` for anything a player or contributor would notice, never edit CHANGELOG.md.
- Secrecy (player views, --gm, redaction): differential tests compare the WHOLE output (text and full JSON `data`) between twin campaigns, never one field. If a test's shown lines move, update pins with `pnpm exec vitest run packages/cli/test/shown-pins.test.ts -u` only after checking each moved line.
- Process tests run the built bin: run `pnpm build` after a src change before running them.
- Never quote or send anything from `private/`.
- NEVER use `git stash`: the stash stack is shared by every worktree and other sessions' entries are on it. Set work aside with a temporary WIP commit on your own branch.
- The machine is shared. While iterating, run only the test files you touch: `pnpm exec vitest run <file>`. Run the FULL check exactly once at the end, and only through this script, which keeps machine-wide full runs to two at a time:
  `tools/dev/fullcheck.sh 2>&1 | tail -60` (two slots machine-wide; it waits for a free one; gate on its exit code with `set -o pipefail`). Never bypass it by running `pnpm check` directly, even if the wait is long: a long wait means other full runs are going.
  If a timing test fails under load, re-run that file alone before calling it a real failure.
- Never stop processes by pattern (`pkill -f`); stop only PIDs you started. Never leave background runs going when you finish.
- Reviewers or tools that run tsc can leave `*.test.d.ts` files: before committing, `git ls-files --others --exclude-standard` must list only files you mean to add.

## Finish

1. Commit with a clear message (end it with your session's `Co-Authored-By` line), then `git push -u origin <branch>`. Commit and push early too, since sessions end without warning. Do NOT open a pull request: the main session opens them.
2. Write the pull request body to `~/.cache/bardo-session/pr-<name>.md`: what changed and why, `Closes #n` lines for the issues fully fixed (and `Part of #n` for partial ones), what you verified (tests, the full check result), and anything left or needing the owner. End it with:
   `🤖 Generated with [Claude Code](https://claude.com/claude-code)`
3. Report back: branch, commit, full-check result (pass/fail, with the failing test names), and any part of the issues you did not do, with the reason.
