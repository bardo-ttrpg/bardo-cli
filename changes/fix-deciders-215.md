### Fixed

- `bardo encounter add --from` with conditions or a chance, and `bardo create --assign` with `--at`, `--text` or `--by-rule`, are refused with `USAGE` instead of dropping the flags in silence (#215).
- A quest step completed by solving a puzzle counts as the quest moving: `bardo check` no longer warns `QUEST_STALLED` right after it, in the GM's view and the party's (#215).
