### Added

- `bardo guide errors <CODE>` prints one refusal code's line instead of the whole table.

### Fixed

- The `commands` topic lost flags on 15 rows (`setup answer`, `module`, `guide`, `quest`, `thread`, `time schedule`, `clock`, `add`, `history`, `fight`, `faction`, `buy`/`sell`, `encounter add`, `puzzle`), and `init` had no row: each row now shows every flag of its command, and a test fails when a row and a command differ.
