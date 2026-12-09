### Fixed

- `bardo session draft` to a player numbers its events by the view's own count, as history does, so a GM-only event before or inside the session no longer shifts them (#96). `events after event N` (`sinceEvent` in `--json`) is the view's number of the last event it saw a line of at or before the session's start, or 0. `bardo session start` and `end` no longer put the campaign's event id (`event`) in their `--json` data. The GM's draft (`--gm`) keeps the campaign's numbers.
