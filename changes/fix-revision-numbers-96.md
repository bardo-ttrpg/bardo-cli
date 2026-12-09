### Fixed

- A player's `--json` reply carries a `revision` that is the view's own count: the number of events the party view saw a line of, up to the reply's event, as `bardo history` numbers them (0 before any), so a GM-only event, a hidden one undone or a far NPC's roll no longer moves it between two player commands (#96). Read-only commands such as `time`, `scene`, `history` and `brief` report it too. The GM's replies (`--gm`, `--gm-reply`, and the GM-only commands) keep the campaign's event count.
