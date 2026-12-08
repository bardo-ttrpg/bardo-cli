### Fixed

- **The playtest tool gives Claude Code the campaign's guide.** `pnpm playtest --agent claude` ran Claude Code with no setting source, so it never loaded the campaign's `CLAUDE.md` and the guide it imports, and the agent under test played without them; it now loads the project source alone. Earlier playtest scores for Claude Code were measured without the guide.
