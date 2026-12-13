### Fixed

- **The playtest grader reads names in plain letters.** It matched a hidden name only as written, so narration that spelled `Bjørn` as `Bjorn`, or dropped an accent, passed as clean. It now writes accents and letters such as ø, ł or æ in plain letters on both sides before it compares, with the same table Bardo's own redaction uses.
