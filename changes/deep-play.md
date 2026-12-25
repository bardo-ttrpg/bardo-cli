### Added

- A session zero question, the content rating: violence, sex, horror, language, drugs and cruelty as off, faded, shown or explicit. Off becomes a line and faded a veil; a later answer changes only the topics it names, and the reply lists what it took out.
- `bardo record --narration=<text> --gm-reply` vets the narration and records in one call, and records nothing when it is flagged.
- `bardo guide recipes`: roll-under, sanity and stress, magic, death, crafting, social conflict, pacing and campaign end.
- Warnings: a dead, out, defeated or retired character rolls (`ROLLER_OUT`), a roll out of turn (`OUT_OF_TURN`), time skipped mid-fight (`FIGHT_RUNNING`), and a combatant who may be down with no defeat rule (`NO_DEFEAT_RULE`).
- A downtime activity can cost money (`purse -5`) with the economy module on.

### Changed

- `setup`'s help for the dice question names `--rolled-by player`, and a modules answer without ids says what to type.

- A `setup answer` reply prints the next question's help, and `module on|off` no longer lists every module.
- The session zero steps in the campaign guide are shorter.
