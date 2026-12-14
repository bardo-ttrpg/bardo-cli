# packages/agents

How Bardo talks to a coding agent: `@bardo/agents` (private, bundled into the CLI and used by `tools/playtest`). The root `AGENTS.md` comes first.

- `src/proc.ts`: runs an agent as its own process group with a timeout, and kills the group and every process carrying the run's marker when it ends.
- `src/streams.ts`: reads the JSON event stream of Claude Code, OpenCode and Codex into the reply, the session id and, for the playtest, what Bardo printed to the agent.
- `src/turn.ts`: one turn of `bardo play`: the command line per agent, the run, the reply.
- No Bardo, campaign or secrecy logic here: the CLI decides what the player sees. Tests: `test/`, `pnpm exec vitest run packages/agents`.
