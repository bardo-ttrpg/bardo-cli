### Fixed

- `bardo check` now reports a hand edit or deletion of a file in `factions/`, and `bardo check --accept` adopts it. The tracked-path test and the playtest's entity checks now come from the shared folder lists.

### Changed

- `bardo setup` at the party question prints `--players <n>` and says it counts the people who play (`bardo setup --all` shows the same); the question asks about people as well as characters. The guide no longer sends the agent to `bardo guide session-zero` for the modules, limits and party forms, which setup prints.
- `bardo guide --write` writes a missing `CLAUDE.md` (`@AGENTS.md`), as it already did `GEMINI.md`, and leaves one that is there. `bardo check` warns `POINTER_MISSING` for a missing `CLAUDE.md` or `GEMINI.md` and names that command; it is a warning only, never an error, as an owner may have left the file out on purpose.
- `bardo check`'s party view says nothing of a problem in a file the party may not see: it leaves no issue, no count, no change in the exit code, `ok` or error code, and a file Bardo refuses to read (a link out of the campaign) is ignored there with the real counts kept. `check --gm` is where those problems, with their paths and line numbers, are named. In the party view `check --accept` adopts only the hand edits the party may see (and makes no commit when there are none), `check --fix` names no line of a log and no file a stopped command's change was left out of, and a stopped command shows one code whatever state its files are in.
- `bardo check` without `--gm` no longer warns `HIDDEN_NAME`; `check --gm` still names the files. A table file is named in the party view only when it reads and is not GM-only, and a GM-only table with blank lines before its header is kept as GM-only.
