### Changed

- A character's knowledge no longer has a size limit: a full `knowledge/<id>.md` goes on in `<id>.2.md` and so on. A campaign that needs that moves to format 3, which an older Bardo refuses; other campaigns stay as they are (ADR 0009).

### Added

- MCP server: the README says a chat app may show the player a call's result, the Game Master's view included.

### Fixed

- `record`, `tell`, `learn`, `set` and the rest no longer refuse, and witnesses no longer stop learning, once a character knows a lot.
- MCP server: `play` is refused at once instead of hanging for 45 s; a relative `--recap-file` or `--file` is read from the campaign folder; a null byte or too much text gets Bardo's own refusal.
