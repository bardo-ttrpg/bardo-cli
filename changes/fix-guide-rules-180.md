### Fixed

- The guide's hard rule 3 no longer lists, by hand and incompletely, the commands that take `--gm` and `--gm-reply`, and no longer says the other changes take no `--gm`: it points to the command table, and a test checks every row of the table against the commands (`counter`, `condition`, `learn`, `distrust`, `undo`, `sell`, the fight commands and the `show` views gained the flags they take). A core-only guide names no module command in that rule.
- The guide no longer says every exit 3 can be run again: only `STALE` and `LOCK_TIMEOUT` can; for the others (a refused `undo`, a lost lock) it says to follow the hint. The core's `PAUSED` line now names the same exceptions as the safety topic.
- Session zero's lists now name `faction` and `fight settings` among what stays open, and a test checks both lists against the events' gates. The guide's limits (days a jump may take, effects, levels, label length, clock segments) come from the constants that enforce them.
- The MCP server's instructions no longer carry the guide's advice about shell loops, chains and running two commands at once.
