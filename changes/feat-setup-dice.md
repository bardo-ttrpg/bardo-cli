### Added

- `bardo setup answer game "<words>" --dice <dice>` saves the dice the player named in `bardo.json`, checked as `bardo roll` checks them (`BAD_DICE` otherwise); `--dice` on any other question is refused. Answering again with another `--dice` replaces them, and without `--dice` they stay. The setup help for the game question tells the agent to add it.
- The tone and narration answers now fill `style.tone` and `style.narration` in `bardo.json`. `bardo undo --gm` takes all of it back.
