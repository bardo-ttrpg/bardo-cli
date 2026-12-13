### Fixed

- An entity file that starts with a byte-order mark (an editor's usual leftover) is read as the entity it is, by every reader: it used to be a file `check` read and the store did not, so commands refused with STALE and the file's names and secrets were not kept hidden in party views.
- `secret:` followed by an unindented key (`owes: "forty crowns"` at column 0) is no longer read as a plain key that shows: `bardo check --gm` reports the file and line (BAD_BLOCK, "indent it by two spaces"), and a party view refuses the file instead of printing the value.
