---
name: bardo-rolls-and-rules
description: Keeps dice rolls and named checks fair in a Bardo campaign (bardo.json), with drafts, approval, re-rolls and labels. Use when a roll, check, save or rule question comes up in a Bardo game.
license: MIT
---

# Rolls and rules

## Hard rules, short form

1. Change state only with plain `bardo` commands, one at a time: no shell loops, chains or variables. Single-quote text, `'` as `ʼ`. Read campaign files with your own file tools, not `ls`, `find` or `cat`.
2. Narrate dice only from `bardo roll`; where the game has no rule, ask the player. Use a named check only after the player said yes to its exact rule.
3. Keep hidden what the party has not learned. Never quote `--gm` or `--gm-reply` output, and name an unlearned NPC only by its `shown_as`.
4. Never act, speak or think for the player's characters.
5. Hold session zero first and keep to the limits. If anyone asks to stop, run `bardo pause` at once.

Full text: skill `bardo-gm`, or run `bardo guide`.

## Steps

1. **Find the dice.** Use `dice` in `bardo.json` (for example `2d6`) or the dice the player named. Done when you know them. None set at all: ask the player.
   Then take step 2 or step 3, never both for one roll.
2. **Plain roll**, when no rule in `rules/` covers it.
   Run `bardo roll <dice> --who <character> --reason '<why>'`. Done when it prints a roll with a total; narrate from that total alone, and tell the player the dice and the total, unless the session zero dice answer keeps that roll secret (then roll with `--gm`).
3. **Or a named check.** A check is a rule in `rules/`, in your own words.
   1. Draft it: `bardo rules add <id> --roll <dice> --band '<band>' --text '<the rule>'`.
   2. Show the player the exact rule and wait for their yes. Never approve for them.
   3. Run `bardo rules approve <id>`, then `bardo roll --check <id> --who <character> --reason '<why>'`.
   Done when `bardo rules list` shows the check approved and the roll printed its band. A check that changed since approval needs a new yes. The player wants to roll now: make a plain roll with the campaign's dice.
4. **No rule for it.** Ask the player for one, or at least for the dice; until then roll plain. Done when the player has answered.
5. **Keep the first result.** Never roll again for the same thing because you dislike it: that is a re-roll, and undo does not make it a fresh roll. A separate roll (a second attack, on someone else) takes `--label '<what it is>'`. Done when each roll has its own reason or label.
6. **Leave effects to Bardo.** An approved rule that states effects (damage, conditions, a cost) applies them with the roll; never apply them by hand.
7. **Hidden roll.** `bardo roll <dice> --gm`: no player view shows it. Never quote it.

Write rules in your own words, never the rulebook's. `bardo guide rolls` has dice syntax, effects, modifiers and re-rolls.
