# tools/playtest

Drives a coding agent (Claude Code, OpenCode) or a scripted player through a game, then checks the result structurally. The root `AGENTS.md` comes first; `README.md` here says how to run it and what each script asserts.

- Real agents run only when the owner asks: each run spends the owner's model usage. `pnpm check` runs the unit tests and the scripted player, never a real agent.
- It runs on Linux only, each agent inside bubblewrap (`src/sandbox.ts`), with private folders (keys, logins, `private/`) hidden from it.
- Runs are written to `private/runs/` of the main checkout: private material, never committed or quoted.
- An assertion is `bardo` (a failure is Bardo's) or `agent` (it measures how the agent played). Only a failed `bardo` assertion fails a run; keep that split when adding one.
- Tests: `tools/playtest/test/`, Linux only: `pnpm exec vitest run tools/playtest`. The scripted runs need `pnpm build` first: a run without a current build fails and says so.
