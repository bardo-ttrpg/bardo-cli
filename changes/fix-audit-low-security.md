### Changed

- The task skills' command examples quote text in single quotes, so the shell runs nothing inside it; quote marks in the text become `ʼ`.

### Fixed

- Downtime with several characters is refused before any die when their timed (or `--gm`-hidden) conditions together would pass the limit of 64.
- Replies for the party no longer tell: an NPC's or secret counter's value in a cost refusal, a stat's hidden value in `advance`, that an absent NPC is defeated, the size of a stack or the closed container of a thing nobody sees, where a clock stands when a tick changes nothing, a secret place in `encounter roll --at`, a GM-only table's id, a good changed out of sight at `sell`, a side left standing after an exit nobody saw, or a hidden thing's kind in `table roll --who`.
- A party refusal of `xp`, `advance`, `downtime` or `time schedule --at` no longer tells whether an id it has not met exists.
- A broken GM-only file or table, and a fenced block in a list or quote inside a GM-only section, keep their text hidden.
- A hidden name or secret of several words is redacted when prose wraps it or doubles a space.
- `bardo play` stops an agent that prints more than 32 MB, and a very long chain of causes in `history.md` no longer overflows.
- A GM-only section now ends only at an unindented heading.
- A hidden name followed by a letter drawn like an apostrophe (`Maraʼs`) is no longer missed by redaction, `vet` or the recap check, and curly and straight apostrophes in a name match each other.
- The limit lines check matches the singular and plural of words ending in -e, and its warnings print the line's own words.
- `brief` shows a bond note with its names, not the stored name tokens.
- The recap check reads unmet entities' descriptions and a secret quest's clues.
- `vet` finds secret values with punctuation and GM-only sentences wrapped over lines.
