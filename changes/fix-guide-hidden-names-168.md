### Fixed

- A `--gm` view now names what the party has not learned by its shown-as first and marks the real name as the GM's: `a hooded pilgrim (GM only, real name: Sister Ide)`, where it read `Sister Ide (to the party: a hooded pilgrim)`. A small model copied the first words it read, and narrated the real name (#168).
- The guide tells the GM to narrate by `bardo scene` without `--gm`, saying the words before the bracket and no `GM only` line until `bardo record` or `bardo learn` gives it to the party.
- The guide says the real name stays unsaid even in the NPC's own speech until `bardo learn --name` gives it to the party.
