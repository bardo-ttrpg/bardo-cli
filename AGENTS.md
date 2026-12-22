# Bardo

MIT-licensed, local, file-based CLI that turns coding agents into tabletop RPG Game Masters. The agent narrates; Bardo calls no AI.

## Layout

Each package below with an `AGENTS.md` has its paths, invariants and tests there; read it before working in it. A new `AGENTS.md` gets a `CLAUDE.md` beside it that imports it.

- `packages/core` (`@bardo/core`, private, bundled): pure game logic. No filesystem, clock, randomness or CLI; the CLI passes them in.
- `packages/agents` (`@bardo/agents`, private, bundled): runs a coding agent one turn at a time, for `bardo play` and `tools/playtest`.
- `packages/cli` (`@bardo-ttrpg/cli`, bin `bardo`): `effect/cli` commands, campaign store, text and `--json` output. tsdown bundles to `dist/main.mjs`; `dist/bardo.mjs` turns on Node's compile cache and imports it. `src/templates/guide.ts` and `src/templates/skills.ts` are the only source of the campaign guide and `skills/`: after editing either, run `pnpm gen:skill` (also writes `examples/test-campaign`'s `AGENTS.md` and `GEMINI.md`). `pnpm gen:example` rebuilds `examples/the-salt-road`.
- `packages/mcp` (`@bardo-ttrpg/mcp`, bin `bardo-mcp`): MCP server and Claude Desktop extension, released with the CLI on the same version.
- `tools/playtest` (unpublished): `pnpm playtest` drives Claude Code, OpenCode or a scripted player and checks the result. Real agents never run in `pnpm check`.
- `tools/dev`: shell helpers: full check slots and CI re-runs.
- `tools/bench` (unpublished): `pnpm bench` times the published bin on 100 to 20,000 events.
- `plugins/bardo`: the Claude Code plugin. Its skills are frozen during the directory-listing appeal (`packages/cli/test/skill.test.ts` pins them by hash).

## Rules

- pnpm and pnpx only (`preinstall` refuses npm). Exact pins (`pins.test.ts`), versions at least three days old (`minimumReleaseAge`).
- `pnpm check` (Biome, types, build, tests) must pass before any merge. While working, run `pnpm exec vitest run <file>`; the package's `AGENTS.md` says what needs a build first.
- A change a player or contributor would notice needs a note in `changes/`, written with `/changelog-note` (`.claude/skills/changelog-note/SKILL.md`). Only the release adds to `CHANGELOG.md`.
- Every change has tests, written first and seen to fail, plus fast-check properties where an invariant matters. A behaviour-preserving change (refactor, removed cast) is pinned instead: a test that passes before and after and fails when the changed line is broken on purpose. An edit compiling erases (cast, annotation, type-only import, compiler flag) is pinned by `pnpm typecheck`. The PR names each pin.
- Test seams (`BARDO_TEST_FAULT` and the others in `packages/cli/AGENTS.md`) exist only in the test build with `BARDO_TESTING=1`. The campaign guide never mentions them.
- Never commit rulebook text, `private/` or secrets. Write rules in your own words (the playtest `no-book-text` check scans tracked files).
- Delete comments that restate the code. A comment guarding an invariant (secrecy, undo, locking, rulebook text) becomes a test before it goes.

## Pull requests

- Work in a worktree at `~/projects/.worktrees/bardo-cli/<name>` (`/bardo-dev:worktrees`); the main clone stays clean on `main`.
- At most two full runs per machine: `tools/dev/fullcheck.sh`. `tools/dev/rerun-mac.sh <pr>...` re-runs CI jobs GitHub cancelled for lack of macOS runners.
- Never send `private/` to an outside service.
- Branch and PR. Never push to `main`, force-push or rewrite pushed history; update by merging `main`.
- Push early as a draft PR and keep pushing: sessions end without warning.
- Merge only when `ci-ok` passes and a fresh session has reviewed the change; `/ready-to-merge` (`.claude/skills/ready-to-merge/SKILL.md`) has the steps. Never merge around a failed job.
- Only the owner pushes tags, publishes releases or deploys the site.

## Writing code

Take the first that works: skip it, reuse the repo, Node's standard library or `effect`, then an installed dependency. A new dependency must replace real code.

- No option, wrapper, config or "for later" code the task does not need. Keep values in the platform's form.
- Fix a bug once, in shared code, after finding every caller.
- Moved code keeps its validation and error handling; never trim secrecy, undo, locking or campaign-file and player-input validation to save lines.
- Shortest diff that reads at a glance; between equals, the one right at the edges.

## TypeScript and Effect

- No `any`: a specific type, or `unknown` narrowed before use. No assertion to silence the compiler.
- Validate untrusted data with Effect Schema; derive the type from the schema where it fits.
- Expected errors go in Effect's typed error channel. Keep success, error and requirement types accurate; never widen one to compile.
- Discriminated unions over shapes that admit impossible states; no needless widening.
- Follow the docs of the installed Effect version. Type properly, but no type-level cleverness a reader must decode.

## Agent skills

Shared skills come from the plugin `bardo-dev` ([agent-skills](https://github.com/bardo-ttrpg/agent-skills#the-skills)): install it once with `claude plugin marketplace add bardo-ttrpg/agent-skills`, then `claude plugin install bardo-dev@bardo-agent-skills`; `.claude/settings.json` names it. Here, `/bardo-dev:security-audit` runs a full audit only when the owner asks, and a `/bardo-dev:refactoring` change to CLI output is also pinned by the scripted playtests (`pnpm playtest --agent scripted --script core-10|rules-10|world-10`) and the leak tests.

Only the skills no other repository needs live here, in `.claude/skills/` (sources: `.claude/THIRD_PARTY.md`): `/effect-type-safety` (an audit against the TypeScript and Effect rules above), `/changelog-note` and `/ready-to-merge`. A skill a second repository needs moves to agent-skills.

## Issues and domain docs

- Issues: GitHub Issues in `bardo-ttrpg/bardo-cli` via `gh` (`docs/agents/issue-tracker.md`).
- Implementer brief: `docs/agents/implement.md`.
- Triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix` (`docs/agents/triage-labels.md`).
- Domain: one context, root `GLOSSARY.md` and `docs/adr/` (`docs/agents/domain.md`).
