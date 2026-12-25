---
name: bardo-end-session
description: Ends a Bardo play session. Drafts the recap from what the party saw, closes quests and saves the session. Use when the player stops, says goodbye or asks for a recap in a Bardo game (bardo.json).
license: MIT
---

# End a session

## Hard rules, short form

1. Change state only with plain `bardo` commands, one at a time: no shell loops, chains or variables. Single-quote text, `'` as `ʼ`. Read campaign files with your own file tools, not `ls`, `find` or `cat`.
2. Narrate dice only from `bardo roll`; where the game has no rule, ask the player. Use a named check only after the player said yes to its exact rule.
3. Keep hidden what the party has not learned. Never quote `--gm` or `--gm-reply` output, and name an unlearned NPC only by its `shown_as`.
4. Never act, speak or think for the player's characters.
5. Hold session zero first and keep to the limits. If anyone asks to stop, run `bardo pause` at once.

Full text: skill `bardo-gm`, or run `bardo guide`.

## Steps

1. Run `bardo session draft`: what happened, as the party saw it. Done when you have read it.
2. Close each quest that ended: `bardo quest close <id> --done|--failed|--abandoned '<how it ended>'` (`bardo quest list` shows them). Keep one main quest open. Done when `bardo quest list` shows only quests still in play.
3. Write the recap in your own words from the draft. Done when it holds only what the party saw.
4. Run `bardo session end --recap '<recap>'`. Keep what only you know for `--gm-recap '<text>'`. Done when it reports the session ended.
5. If it refuses with `RECAP_LEAK`, the refusal is for you alone: never show it to the player. Rewrite the recap and run the command again. A session title and a roll's `--label` are checked the same way. Done when the command is accepted.
6. Show the player the recap, then tell them in a sentence where things stand, and that next time they open their agent in the campaign folder (give its full path).
