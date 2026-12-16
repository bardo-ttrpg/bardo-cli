# Working on Bardo

Bardo is an MIT-licensed, local, file-based CLI that turns coding agents into tabletop RPG Game Masters. The agent narrates; Bardo calls no AI.

## Layout

- `packages/core` (`@bardo/core`, private, bundled into the CLI): pure game logic. It has no filesystem, clock, randomness or CLI access. Pass those in from the CLI.
- `packages/agents` (`@bardo/agents`, private, bundled into the CLI): how Bardo runs a coding agent one turn at a time (the process, its event stream, the reply). Used by `bardo play` and `tools/playtest`.
- `packages/cli` (`@bardo-ttrpg/cli`, bin `bardo`): `effect/cli` commands, the campaign store, text and `--json` output. tsdown bundles everything into `dist/main.mjs`; the bin, `dist/bardo.mjs`, turns on Node's compile cache and imports it. `src/templates/guide.ts` is the single source of the campaign guide (the example campaign's `AGENTS.md` and `GEMINI.md`) and, with `src/templates/skills.ts`, of the skills in `skills/` (`bardo-gm` and the task skills); the plugin's copy in `plugins/bardo/` is frozen (pinned by hash in `skill.test.ts`): run `pnpm gen:skill` after editing either.
- `packages/mcp` (`@bardo-ttrpg/mcp`, bin `bardo-mcp`): Bardo as an MCP server, for chat apps without a terminal. Two tools over the CLI, which runs as a child process per command; its instructions reuse the guide's role and hard rules. `pnpm --filter @bardo-ttrpg/mcp run pack:mcpb` builds `bardo.mcpb`, the Claude Desktop extension. It is released with the CLI, same version, by `publish-mcp.yml`.
- `tools/playtest` (`@bardo/playtest`, unpublished): `pnpm playtest` drives Claude Code, OpenCode or a scripted player through a game and checks the result structurally. Its README says how; real agents never run in `pnpm check`.
- `tools/bench` (`@bardo/bench`, unpublished): `pnpm bench` times the published bin on campaigns of 100 to 20,000 events.
- `plugins/bardo`: the Claude Code plugin folder; its skills are frozen while the directory listing is under appeal.

These four have an `AGENTS.md` of their own (`packages/core`, `packages/cli`, `packages/mcp`, `tools/playtest`): where things are in it, its invariants and how to test it. Read it before working there.

## Rules

- Use pnpm and pnpx only, never npm or npx (the root `preinstall` refuses them). Pin dependencies exactly (`pnpm add` does; `pins.test.ts` checks it). New versions must be at least three days old (`minimumReleaseAge`).
- `pnpm check` must pass before any merge: Biome, types, build, tests. While working, run the test files you changed (`pnpm exec vitest run <file>`); the package's `AGENTS.md` says what needs a build first.
- A change a player or a contributor would notice gets a note in `changes/<branch>.md`, with any `/` in the branch's name made a `-` (a `### Fixed`, `### Added` or other Keep a Changelog heading, then one `- ` line per change). Never edit `CHANGELOG.md` in a pull request, the release's own excepted (CI's `changelog-guard.ts` checks it): `pnpm changelog` folds the notes in when releasing. The one other exception: when a change makes a line already under `## [Unreleased]` wrong, correct that line in place, so that no place you change adds more lines than it removes (new ones still go in the note), and put a line `CHANGELOG-CORRECTION: <what was wrong>` in the pull request's description (the check looks for it).
- Every change comes with tests, written first and seen to fail, and property tests (fast-check) where an invariant matters. The one exception is a change meant to keep behaviour the same (a refactor, a removed cast): it is pinned instead, by a test that passes before and after and fails when the changed line is broken on purpose. An edit that compiling erases (a cast, a type annotation, a type-only import, a compiler flag) changes no line of the built code, so there is nothing to break: `pnpm typecheck` is its pin. The pull request names each pin.
- Test seams exist only in the test build (`packages/cli/dist-test/`, made by `pnpm build`, never published; the process tests run it) and work only when `BARDO_TESTING=1` is also set: `BARDO_TEST_FAULT=<step>` exits the process after that commit step (`lock-temp`, after a lock file's temp file is written and before it is linked into place; `lock`, `journal`, `undo`, `files`, `index`, `state`, `events`, `dice`, `clear`; `upgrade-<step>` for the same step of a format-1 campaign's upgrade), `BARDO_TEST_FAULT=render` makes a command's text output fail after its commit, `BARDO_LOCK_WAIT_MS=<ms>` sets the 5 s lock wait (shorter, or longer where a test queues many commands), `BARDO_INDEX_SETTLE_MS=<ms>` shortens the 2 s a file must stand unchanged before the entity index trusts its stamp, and `BARDO_LOG_CAP_BYTES=<n>` lowers the 256 MB limit on the event and dice logs. They are for the process tests only and are not mentioned in the campaign guide.
- Keep commands thin: load, decide in core, commit. Only `src/output.ts` and `src/main.ts` touch `console`, `process.stdout` or `process.stderr` (Biome's `noConsole` and `invariants-output-gate.test.ts` check it).
- Never commit rulebook text, private test material (`private/`) or secrets. Write rules in your own words: the playtest `no-book-text` check looks for copied rulebook text in tracked files.
- Comments that only restate the code go. A comment that guards an invariant (secrecy, undo, locking, rulebook text) is turned into a test before it is deleted, never just deleted.

## Pull requests

- Work in a branch and merge through a pull request. Never push to `main`, never force-push, never rewrite pushed history; bring a branch up to date by merging `main` into it.
- Push early, as a draft pull request, and keep pushing: a session can end without warning, and work left uncommitted is easy to lose.
- A pull request merges when `ci-ok` passes (every CI job passed, or was skipped because the change touched documentation alone) and a fresh session, with no memory of writing it, has reviewed it, running each finding and reporting the command, its output and the expected output. A failure GitHub caused (a runner that never started, a cancelled job) is re-run, never merged around.
- Only the owner pushes a tag, publishes a release or deploys the site.

## Writing code

Take the first option that works: skip what nobody asked for, then reuse what the repo already has, then Node's standard library or `effect`, then an installed dependency. A new dependency must replace real code, never a few lines.

- No option, wrapper, config or "for later" code the task does not need. Keep values in the form the platform gives them.
- Fix a bug once, in the shared code, after finding every caller.
- Moved or merged code keeps its validation and error handling. Never trimmed to save lines: secrecy, undo, locking, validation of campaign files and player input.
- The shortest diff that reads at a glance wins; between equals, take the one that is right at the edges.

### TypeScript and Effect

- Avoid `any`: use a specific type, or `unknown` narrowed before use.
- Never use a type assertion to silence the compiler.
- Validate untrusted data with Effect Schema, and derive the type from the schema where it fits.
- Model expected errors in Effect's typed error channel, and keep each Effect's success, error and requirement types accurate: never widen one to make code compile.
- Prefer discriminated unions to object shapes that admit impossible states, and avoid widening a type without need.
- Follow the official documentation of the installed Effect version.
- Type properly where it is possible rather than working around the compiler, but never at the cost of readability: no type-level cleverness a reader has to decode.

## Agent skills

Skills that more than one Bardo repository uses come from the plugin `bardo-dev` in [bardo-ttrpg/agent-skills](https://github.com/bardo-ttrpg/agent-skills), installed once per machine (`claude plugin marketplace add bardo-ttrpg/agent-skills`, then `claude plugin install bardo-dev@bardo-agent-skills`; `.claude/settings.json` names it, so Claude Code offers it here). Claude calls its `tdd`, `code-review`, `codebase-design`, `diagnosing-bugs`, `domain-modeling`, `grilling`, `prototype`, `research`, `writing-for-agents` and `unslop` (prose people read: docs, READMEs, change notes) when they fit; people type `/bardo-dev:grill-with-docs` (decisions into `GLOSSARY.md` and ADRs), `/bardo-dev:improve-codebase-architecture`, `/bardo-dev:retro` (after a session), `/bardo-dev:refactoring`, `/bardo-dev:no-comments`, `/bardo-dev:typescript-best-practices` and `/bardo-dev:security-audit` (a full audit only when asked). Its README lists them all. For `/bardo-dev:refactoring` here, a change that touches the CLI's output is pinned also by the scripted playtests (`pnpm playtest --agent scripted --script core-10|rules-10|world-10`) and the leak tests.

Only the skills no other repository needs live here, in `.claude/skills/` (see `.claude/THIRD_PARTY.md`): `/effect-type-safety`, an audit against the TypeScript and Effect rules above, since only this repo uses Effect. A skill a second repository needs moves to agent-skills.

### Issue tracker

GitHub Issues in `bardo-ttrpg/bardo-cli`, through `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: a root `GLOSSARY.md` plus `docs/adr/`. See `docs/agents/domain.md`.
