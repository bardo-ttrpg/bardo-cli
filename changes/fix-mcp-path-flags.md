### Changed

- The MCP server now refuses `--file` (handout) and `--recap-file` (session end), in `--flag value` and `--flag=value` form, before it runs `bardo`: it names no file on the machine. The refusal says to give the text inline (`handout <player> "<text>"`, `session end --recap "<text>"`), and the guide it serves says the same.
