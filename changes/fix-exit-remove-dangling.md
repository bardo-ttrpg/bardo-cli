### Fixed

- `bardo exit <from> <to> --remove` removes an exit whose target place does not exist, and the party is shown nothing of it. Only the from place has to exist. With `--both`, a way back that is not there is skipped instead of refused.
- In the party's reply, `exit --remove` of a way to a secret place the party has not found, with or without `--both`, reads exactly as the same removal of a way to an id no place has. A refusal there names the id that is missing, quoted, so the party's reply redacts it.
- The DANGLING_EXIT warning of `bardo add` says how to fix it: add a place with that exact id (`--id`) or remove the exit.
