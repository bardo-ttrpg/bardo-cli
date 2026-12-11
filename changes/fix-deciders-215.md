### Fixed

- `bardo encounter add --from` with conditions or a chance, and `bardo create --assign` with `--at`, `--text` or `--by-rule`, are refused with `USAGE` instead of dropping the flags in silence (#215).
- A quest step completed by solving a puzzle counts as the quest moving: `bardo check` no longer warns `QUEST_STALLED` right after it, in the GM's view and the party's (#215).
- `bardo buy` grows a carried stack of the good only while it is still exactly as a purchase wrote it; a stack with a condition, counter, fact or text of its own stays as it is and the purchase makes a new thing (#215).
- Character creation by a rule gives the character the rule's facts with the type and spelling the rule file gives them: `badge: "007"` stays the text `007` and `sworn: "true"` stays text, no longer a number or a boolean (#215).
- `bardo time advance --until` reads a date as the clock prints it when a weekday's name has a space (`Market Day 3 Sowing, year 413, 08:00`), instead of refusing `BAD_DATE` (#215).
- With the simulation module, one long advance delivers the rumours that one-day advances would: a rumour that ran out inside a summed tick no longer loses its last arrivals (#215).
- A pull request that changes only the root `LICENSE` runs CI's tests, as `distribution.test.ts` compares the packaged licences with it (#215).
- Fight: a combatant who leaves on their own turn and rejoins with `--after` no longer takes the turn along. The turn passes to the next combatant still in the fight, as `fight turn` would have, so those in between keep their turn this round, and the party's round and turn count agree (#214). When the leaver held the last turn of the round, `fight join --after` is refused with a hint to pass the turn first.
