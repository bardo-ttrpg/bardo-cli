### Added

- `skills/` now holds six short task skills beside `bardo-gm`: `bardo-new-campaign`, `bardo-session-zero`, `bardo-play-turn`, `bardo-rolls-and-rules`, `bardo-secrets` and `bardo-end-session`. Each opens with the hard rules in five lines, then numbered steps that end in a check. `bardo-gm` keeps its name, still works alone, and gains a table that sends the agent to the task skill (or to `bardo guide <topic>` when it is not installed). `npx skills add bardo-ttrpg/bardo-cli --skill 'bardo-*'` installs them all.

### Changed

- `bardo-gm` now lists its first steps in the order Bardo needs: the command, the campaign, session zero, the brief, then `bardo session start`; it skips reading the whole guide when the task skills are installed.
- When the last session zero question is answered, `bardo setup` says to build the world and the characters and get the player's yes on their character and on each rule before `bardo setup done`; it used to name only the main quest, so agents closed session zero before building.
