### Added

- `bardo roll --faces 4,2`: a player can roll their own dice and you record what each die showed, for party characters only. The session zero dice answer says who rolls (`bardo setup answer dice "..." --rolled-by player`); such rolls are marked player-rolled.
- A stat can size a dice pool, such as `{agi}d6>=5`. A secret stat sizes a `--gm` roll only.
- A band can be written `6-:miss` (6 or less).

### Fixed

- `--band -6:miss` with a space works, as do `--modifiers -2..+2` and `--faces -1,0`.
- A bad `--band` or `--effect` is named by its place, so the message no longer reads `“…”`.
