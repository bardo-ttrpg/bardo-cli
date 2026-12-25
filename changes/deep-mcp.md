### Added

- `bardo check --gm` warns `KNOWLEDGE_NEARLY_FULL` when a knowledge file is at 80% of its 400 claims or 48 KB.
- MCP server: the README says a chat app may show the player a call's result, the Game Master's view included.

### Fixed

- `bardo record` no longer refuses `TOO_MANY_CLAIMS` when a witness's knowledge file is full: it records, and `--gm-reply` (for a party character, any reply) warns `KNOWLEDGE_FULL` with who did not learn it.
- `KNOWLEDGE_FULL` no longer suggests `learn --forget`, which frees no room.
- MCP server: `play` is refused at once instead of hanging for 45 s; a relative `--recap-file` or `--file` is read from the campaign folder; a null byte or too much text gets Bardo's own refusal.
