### Fixed

- `bardo exit <from> <to> --remove` removes an exit whose target place does not exist (only the from place has to exist; with `--both` only the way out is removed). Its refusals name the id that is missing, and the party's reply stays the same for a hidden place and for a miss.
- The DANGLING_EXIT warning of `bardo add` says how to fix it: add a place with that exact id (`--id`) or remove the exit.
