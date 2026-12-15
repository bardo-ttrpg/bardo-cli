### Changed

- `bardo add place "<name>" --gm` and `bardo add faction "<name>" --gm`, with neither `--shown-as` nor `--id`, now make the next free `place-<n>` or `faction-<n>` and say why, so the commands you run name nothing. `--shown-as` and `--id` work as before.
- `bardo check --gm` warns `ID_REVEALS_NAME` about an older secret place whose id holds a word of its name. Existing ids are kept.
