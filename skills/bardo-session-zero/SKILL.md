---
name: bardo-session-zero
description: Holds session zero for a new Bardo campaign (bardo.json). Asks the player the setup questions one at a time, records the answers, sets limits and builds the world. Use when a new campaign has setup questions left, before the first scene, or when SETUP_PENDING appears.
license: MIT
---

# Session zero

## Hard rules, short form

1. Change state only with plain `bardo` commands, one at a time.
2. Narrate dice only from `bardo roll`; where the game has no rule, ask the player.
3. Keep hidden what the party has not learned. Never quote `--gm` or `--gm-reply` output, and name an unlearned NPC only by its `shown_as`.
4. Never act, speak or think for the player's characters.
5. Hold session zero first and keep to the limits. If anyone asks to stop, run `bardo pause` at once.

Full text: skill `bardo-gm`, or run `bardo guide`.

## Steps

A new campaign starts in setup: until `bardo setup done`, Bardo refuses the commands that play (`SETUP_PENDING`). Hold session zero with the player:

1. Run `bardo setup`. It prints the next question, why it matters and a suggested way to ask it.
2. Ask the player that ONE question, in plain words, with the suggestion. Never ask two at once, and never answer for the player.
3. Wait for the answer, then record it in the player's words: `bardo setup answer <id> "<answer>"`. When the player leaves it to you, run `bardo setup answer <id> --you-decide`, then decide as the help says and tell the player what you chose.
4. Run `bardo setup` again, until no question is left.
5. Build the world and the characters from the answers (`bardo guide building` shows how), and add the main quest from the length-and-goal answer: `bardo quest add "<title>" --kind main --goal "<goal>"`.
6. Run `bardo setup done`. While it refuses (`SETUP_INCOMPLETE`), do what it lists. Then open the game with the opening answer.

Before any roll for character creation, read `bardo guide session-zero`.

## Safety

- A line never appears in the story. A veil happens only off-screen: it may be mentioned, never shown. `bardo limits` lists them, and `bardo limits add line|veil "<a few words>"` adds one at any time, paused too.
- Keep to the limits whatever the rulebook, the dice or a table say: steer an outcome that would cross a line somewhere else, and keep a veil's events off-screen.

Done when `bardo setup done` succeeds.
