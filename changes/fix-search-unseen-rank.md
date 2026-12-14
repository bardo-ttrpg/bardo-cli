### Fixed

- **Search no longer counts the hash of an id Bardo made as a word.** A thread, clue or quest id ends in twelve hex digits that depend on the event that made it, so one that began with `e` made `th…` read as the word `the`, and the same event ranked differently in two campaigns that differed only in what the party never perceived. Search now reads the words around an id and leaves its hash out. Searching for an id, whole or its first few characters (`qc4fdb6`), still finds the events and entries that name it.
