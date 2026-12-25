### Added

- Each module says when to use it and what it needs (`bardo module`, `bardo setup`), and what it is still missing: on `module on`, `setup done`, `check --gm` (`MODULE_NEEDS`) and `brief --gm`.
- `setup answer modules --why` keeps the rulebook evidence with the choice (shown by `setup --all --gm` alone), and the modules question has five grouped questions for a game without a rulebook.
- `module on|off --gm-reply` shows the GM what went stale while a module was off (durability, negative purses, finished puzzles, days not simulated) or what switching off leaves stranded; `check --gm` warns `MODULE_STALE`.
- `brief --gm` writes NPC ids, a table line (tone, narration, danger, dice) and nudges (stalled quest, full clock, NPC without a profile).

### Changed

- `brief --gm` leaves out session zero's events.
- Switching the simulation off keeps the last exchange rates and market stock in prices instead of returning to the pack's.
