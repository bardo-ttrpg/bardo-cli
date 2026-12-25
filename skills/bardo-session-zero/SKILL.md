---
name: bardo-session-zero
description: Holds session zero for a new Bardo campaign (bardo.json). Asks the player the setup questions one at a time, records the answers, sets limits and builds the world. Use when a new campaign has setup questions left, before the first scene, or when SETUP_PENDING appears.
license: MIT
---

# Session zero

## Hard rules, short form

1. Change state only with plain `bardo` commands, one at a time: no shell loops, chains or variables. Single-quote text, `'` as `ʼ`. Read campaign files with your own file tools, not `ls`, `find` or `cat`.
2. Narrate dice only from `bardo roll`; where the game has no rule, ask the player. Use a named check only after the player said yes to its exact rule.
3. Keep hidden what the party has not learned. Never quote `--gm` or `--gm-reply` output, and name an unlearned NPC only by its `shown_as`.
4. Never act, speak or think for the player's characters.
5. Hold session zero first and keep to the limits. If anyone asks to stop, run `bardo pause` at once.

Full text: skill `bardo-gm`, or run `bardo guide`.

## Steps

Until `bardo setup done`, Bardo refuses the commands that play (`SETUP_PENDING`).

1. Run `bardo setup`. Done when it prints a question, or none is left.
2. Ask the player that ONE question, in plain words, with its suggestion, then end your reply and wait. Never answer for the player, even when you cannot ask through a tool: ask in your reply.
3. Record the answer in the player's words: `bardo setup answer <id> '<answer>'`. Only when the player's own message leaves it to you, add `--you-decide`, decide as the help says and say what you chose. When the game answer names dice, add `--dice <dice>` (`--dice 2d6`). Back to step 1.
4. Record each limit once: the limits answer already lists it. Run `bardo limits` before `bardo limits add line|veil '<a few words>'`.
5. Build from the answers, reading only the topic the step needs:
   - `bardo guide building` before `bardo add`
   - `bardo guide story` before the main quest (`bardo quest add '<title>' --kind main --goal '<goal>'`)
   - `bardo guide session-zero` before `bardo create`
   - `bardo guide tables` before `bardo table add`
6. Show the player the character; wait for their yes.
7. Draft each named check: `bardo rules add` (`bardo guide rolls`). Show its exact rule, wait for the yes, then `bardo rules approve <id>`. Never edit `rules/`, `tables/` or any campaign file when a command exists.
8. Only then run `bardo setup done`. While it refuses (`SETUP_INCOMPLETE`), do what it lists. Then open the game with the opening answer.

## Safety

A line never appears in the story; a veil happens only off-screen. `bardo limits` lists them. Keep to them whatever the rulebook or dice say.
