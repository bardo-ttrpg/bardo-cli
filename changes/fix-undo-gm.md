### Changed

- **`bardo undo` needs `--gm`: it is a GM command.** Without `--gm` it refuses with `USAGE` and a hint to run `bardo undo --gm`, the same reply whatever the log holds. With `--gm` it works as before and replies with the GM view. `--gm-reply` is gone from `undo`; `--gm` takes its place. The guide, the command table, the README and the pause and safety hints say `bardo undo --gm`. `bardo undo --gm-reply` is refused as `USAGE` with a hint to run `bardo undo --gm`.
