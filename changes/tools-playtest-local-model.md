### Added

- `pnpm playtest --agent opencode --model strata/<name>` plays a model the local Strata server serves, which costs nothing, as well as the free OpenCode Zen ones.

### Fixed

- `pnpm playtest --agent opencode` works with OpenCode 2, which has no `--dir`: the harness runs it in the campaign folder.
