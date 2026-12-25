### Fixed

- A `bardo guide --write` that was stopped part-way now writes `AGENTS.md` when the next command finishes it.
- The MCP server no longer runs a command without a campaign when its `--help` is turned back off, as in `init <folder> --help false`.
- When the limits file cannot be read, the session-zero answer now shows even if a readable veil holds the same words.
- `bardo world seed` now refuses a faction conflict instead of going ahead.
- `bardo downtime` now refuses, before rolling, effects that a mix of results over several periods could not hold.
- The playtest and `bardo play` report a log file that cannot be written instead of stopping with an unhandled error.

### Changed

- `bardo play` with Claude Code now denies edits of agent settings in the campaign (`.claude/`, `.mcp.json`, `CLAUDE.md` and the like).
- `bardo` keeps Node's compile cache in `~/.cache/bardo` instead of the shared temp folder.
- The dice skill now says a plain roll and a named check are alternatives.
