### Fixed

- `bardo play --timeout` above 2147483 seconds is refused; it used to time out every turn at once.
- A hand-edited exit event with fields of the wrong type no longer prints them in a player's history.
- `bardo play` with OpenCode and Codex: the playtest now sees an OpenCode turn cut short after a tool call as incomplete, collects what Bardo printed to Codex, and no longer reads `--gm` in quoted text as the GM flag.

### Changed

- The documentation says that `bardo play` does not support agents installed only as Windows `.cmd` shims.
