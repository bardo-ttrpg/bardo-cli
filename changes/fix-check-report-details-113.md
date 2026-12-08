### Fixed

- **`bardo check` reports a file it cannot read once, and says when a path is hidden.** With an entity file linked out of the campaign, `check --gm` added `UNKNOWN_HOLDER` for what the entity knows and a `HAND_EDIT` saying the file was deleted, beside its `BAD_FILE`; it now gives the `BAD_FILE` alone, and in `--json` that error carries the file's `path`. In the party's report, an error that names a file whose path shows a hidden name now comes with the `PATHS_HIDDEN` warning, as every other hidden path does.
