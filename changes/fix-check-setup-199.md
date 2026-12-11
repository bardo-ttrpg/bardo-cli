### Fixed

- `bardo check` now reports a hand edit or deletion of a file in `factions/`, and `bardo check --accept` adopts it. The tracked-path test and the playtest's entity checks now come from the shared folder lists.

### Changed

- `bardo setup` at the party question prints `--players <n>` and says it counts the people who play (`bardo setup --all` shows the same); the question asks about people as well as characters. The guide no longer sends the agent to `bardo guide session-zero` for the modules, limits and party forms, which setup prints.
- `bardo guide --write` writes a missing `CLAUDE.md` (`@AGENTS.md`), as it already did `GEMINI.md`, and leaves one that is there. `bardo check` warns `POINTER_MISSING` for a missing `CLAUDE.md` or `GEMINI.md` and names that command; it is a warning only, never an error, as an owner may have left the file out on purpose.
- `bardo check`'s party view no longer names entity files or entities the party does not know: an issue is shown as it is only when its file is one the party may know (a known entity's file, a known holder's knowledge file, or a file that names no entity) and nothing in it names an entity the party does not know; any other issue is shown as `ENTITY_FILE_ISSUE` with no path or detail. `bardo check --gm` names them. The counts of issues still show that something is wrong.
- `bardo check` without `--gm` no longer warns `HIDDEN_NAME` (it showed that a hidden name clashed with another word); `check --gm` still names the files. A table file is named in the party view only when it reads and is not GM-only, and a GM-only table with blank lines before its header is kept as GM-only. A stopped command's refusal names nothing in the party view.
