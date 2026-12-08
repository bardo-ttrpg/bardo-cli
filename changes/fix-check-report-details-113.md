### Fixed

- **`bardo check --gm` reports a file it cannot read once.** With an entity file linked out of the campaign, `check --gm` added `UNKNOWN_HOLDER` for what the entity knows and a `HAND_EDIT` saying the file was deleted, beside its `BAD_FILE`; it now gives the `BAD_FILE` alone, and in `--json` that error carries the file's `path`.
