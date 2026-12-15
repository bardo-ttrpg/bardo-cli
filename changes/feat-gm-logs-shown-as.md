### Fixed

- `history --gm`, the recent events of `brief --gm` and `thing --gm` name a person or thing the party has not learned by its shown-as, in the text and in `--json`, instead of its real name. The stored log is unchanged, and the real name shows once the party learns it (`learn --name`). An old event that names someone without referencing them still reads as written.
