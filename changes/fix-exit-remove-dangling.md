### Fixed

- `bardo exit <from> <to> --remove` removes an exit whose target place does not exist. Only the from place has to exist. Characters standing at the place it leaves from see the removal, as they saw the way.
- In the party's reply, `exit --remove` of a way to a secret place the party has not found, with or without `--both`, reads as the same removal of a way to an id no place has, except that nobody is shown the removal of the secret one. With `--both`, a way back that is not there is skipped only when that place is secret; for a public place it is still refused with `NO_EXIT`.
- A refusal of `exit` for a missing target names that id, quoted, so the party's reply redacts it.
- The DANGLING_EXIT warning of `bardo add` says how to fix it: add a place with that exact id (`--id`) or remove the exit.

### Changed

- The campaign guide tells the GM to give a secret place an id that gives nothing away (`--shown-as` or `--id`), and says the player sees no commands in `bardo play`.
