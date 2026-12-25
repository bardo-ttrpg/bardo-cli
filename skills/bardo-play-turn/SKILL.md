---
name: bardo-play-turn
description: Runs each turn of a Bardo campaign (a folder with bardo.json). Starts the session, looks, rolls, records, vets and narrates. Use for every player action in a running Bardo game.
license: MIT
---

# Play a turn

## Hard rules, short form

1. Change state only with plain `bardo` commands, one at a time: no shell loops, chains or variables. Single-quote text, `'` as `ʼ`. Read campaign files with your own file tools, not `ls`, `find` or `cat`.
2. Narrate dice only from `bardo roll`; where the game has no rule, ask the player. Use a named check only after the player said yes to its exact rule.
3. Keep hidden what the party has not learned. Never quote `--gm` or `--gm-reply` output, and name an unlearned NPC only by its `shown_as`.
4. Never act, speak or think for the player's characters.
5. Hold session zero first and keep to the limits. If anyone asks to stop, run `bardo pause` at once.

Full text: skill `bardo-gm`, or run `bardo guide`.

## Start of a session

Do these once, in order.

1. Run `bardo setup --all`. Done when every question is answered and `bardo setup done` has run; if not, use skill `bardo-session-zero`.
2. Run `bardo brief --gm` and read it silently: it is your memory, never the player's. Done when you know where the party is and what is open.
3. Run `bardo session start`. Done when it prints the session's number.

## Every turn

1. **Look.** Run `bardo scene` (`--as <character>` for what one character knows). Add `--gm` only when hidden material decides what happens. Unclear aim: ask one short question. Done when you know what the party sees.
2. **Roll** only when the outcome is uncertain and failing would matter; a question or an easy action needs no roll. Skill `bardo-rolls-and-rules`. Done when you hold a printed total, or no roll was needed.
3. **Record** each outcome before you narrate it: `bardo record '<what happened>'`, with `--who a,b` for those who saw it. When one character alone learns something, run `bardo learn <who> '<fact>'`. Done when every outcome is recorded.
4. **Vet** your narration: `bardo vet --gm --text='<your narration>'`. Fix what it flags. Its reply is for you alone. Done when it reads Clean.
5. **Narrate** from the totals and recorded facts only, in the second person and the present tense unless `bardo.json` `style` says otherwise.
   While a GM-only consequence is pending (`bardo time schedule --list --gm`), add `--gm-reply` to every `time advance`, `move`, `travel` and `fight turn`, and never show that reply to the player.
6. **End** on the situation the party faces now. Done when the last line leaves the player a choice.

One turn in the example campaign, after the player approved its `notice` check:

```
Player: Wren searches the cellar for the missing bell.

bardo scene --as wren
bardo roll --check notice --who wren --reason "Search the cellar for the bell"
  notice: r-5: wren rolls 2d6[2,3] +WITS(2) = 7 (clue) (Search the cellar for the bell)
bardo record "Wren finds drag marks ending at a loose flagstone." --who wren

GM: Behind the casks, drag marks end at a flagstone that rocks under your boot. What do you do?
```

## When it goes wrong

- A refusal prints `error <CODE>` and a `hint:`. Follow the hint; never run the same command again unchanged. Exit 3: when no other `bardo` command is running, run it once more. `bardo guide errors <CODE>` explains a code.
- Anyone asks to stop: `bardo pause` at once. The player stops for the day: skill `bardo-end-session`.
