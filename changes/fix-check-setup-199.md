### Fixed

- `bardo check` now reports a hand edit or deletion of a file in `factions/`, and `bardo check --accept` adopts it. The tracked-path test and the playtest's entity checks now come from the shared folder lists.

### Changed

- `bardo setup` at the party question prints `--players <n>` and says it counts the people who play (`bardo setup --all` shows the same); the question asks about people as well as characters. The guide no longer sends the agent to `bardo guide session-zero` for the modules, limits and party forms, which setup prints.
- `bardo guide --write` writes a missing `CLAUDE.md` (`@AGENTS.md`), as it already did `GEMINI.md`, and leaves one that is there. `bardo check` warns `POINTER_MISSING` for a missing `CLAUDE.md` or `GEMINI.md` and names that command; it is a warning only, never an error, as an owner may have left the file out on purpose.
- `bardo check`'s party view no longer names an entity file the party does not know (a GM-only faction or place, an NPC it has not met) in a hand-edit warning or in what `--accept` adopted; `bardo check --gm` names them.
