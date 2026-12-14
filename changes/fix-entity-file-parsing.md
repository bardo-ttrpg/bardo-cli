### Fixed

- An entity file that starts with a byte-order mark (an editor's usual leftover) is read as the entity it is, by every reader: it used to be a file `check` read and the store did not, so the file was missing from party views, party `check` counted one entity fewer than `check --gm`, and a command that writes failed with STALE.
- `secret:` followed by an unindented key (`owes: "forty crowns"` at column 0) is no longer read as a plain key, which `check` passed without a word and which a command that records the value then stored unhidden (the party's `history` showed it): `bardo check --gm` reports the file and line (BAD_BLOCK, "indent it by two spaces"), and a party view refuses the file instead of printing the value.

### Changed

- `bardo check` for the party no longer names a GM-only file that shares an id with another (a copy such as `npcs/hollis-copy.md` next to `npcs/hollis.md`), whichever sorts first, readable or broken: the party's file is the one at the canonical path of the kind the party knows the id as (a copy in `factions/` counts too), and the report is that of the campaign without the other files. `check --gm` reports them all.
- The party's other views (scene, brief, history, search, time, map, guide, `--json`, `scene --as`) read past such a copy instead of refusing with "A campaign file cannot be read": their output is that of the campaign without it. A command that writes, and any `--gm` view, still refuse and name both files.
- What a GM-only copy of an id hides (its secret values, and its name and aliases behind a `shown_as`) stays hidden from the party's views, the party's own entity is never hidden by it, and a copy in `factions/` is protected the same way. A command that decides without the lock (counter, learn, fight, story, rules, world, tell, distrust) refuses beside a copy, as one that writes does.
