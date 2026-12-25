---
name: bardo-secrets
description: Keeps hidden things hidden in a Bardo campaign (bardo.json). Covers GM-only notes, secret facts, unlearned NPC names and --gm versus --gm-reply. Use when adding an NPC or a secret, recording what someone learns, or checking narration for spoilers.
license: MIT
---

# Secrets

## Hard rules, short form

1. Change state only with plain `bardo` commands, one at a time: no shell loops, chains or variables. Single-quote text, `'` as `ʼ`. Read campaign files with your own file tools, not `ls`, `find` or `cat`.
2. Narrate dice only from `bardo roll`; where the game has no rule, ask the player. Use a named check only after the player said yes to its exact rule.
3. Keep hidden what the party has not learned. Never quote `--gm` or `--gm-reply` output, and name an unlearned NPC only by its `shown_as`.
4. Never act, speak or think for the player's characters.
5. Hold session zero first and keep to the limits. If anyone asks to stop, run `bardo pause` at once.

Full text: skill `bardo-gm`, or run `bardo guide`.

## Steps

1. **Put the secret where it hides.** Use `--gm-text`, `--secret key=value` or a `## GM only` part of a file, never `--text`. A secret value needs at least 2 characters. Done when `bardo scene` does not show it.
2. **Name a new NPC.** Run `bardo name --gm` and pick one of its names. Add the NPC with an id that names nothing and a `--shown-as`: `bardo add npc '<name>' --shown-as '<what the party sees>'`.
   Make each `--shown-as` tell the NPC apart from the others (`a heavy-set thug`, never two `a thug`). Done when `bardo scene` shows only the shown-as.
3. **Read hidden views with care.** Add `--gm` to a view only when hidden material decides what happens (`--gm --as <npc>` shows what an NPC knows). A `--gm` view shows an unlearned name as its shown-as and id: use the id in commands, say only the shown-as.
4. **Choose the right flag on a change.** `--gm` means the change is your secret and nobody sees it. `--gm-reply` gives you the whole reply and hides nothing from anyone. Never quote the output of either to the player. `bardo guide secrets` lists which changes take which.
5. **Record what is learned.** `bardo learn <who> '<fact>'`; with `--name <npc>` when one learns an NPC's real name; with `--secret <entity>:<key>` for each character who learned a secret.
   Until then players see `[hidden]`; do not tell it. Done when learn ran for each character who learned it. If `learn` warns `SECRET_STILL_HIDDEN`, the fact is recorded but the value stays hidden: keep it from the player too.
6. **Vet before you send.** Run `bardo vet --gm --text='<your narration>'` until it reads Clean. In rule explanations, tables and asides too, call an unlearned NPC by its shown-as; for a name you made up a moment ago, say it has a hidden name, never what you named it.
7. A refusal about something the party does not know of is yours alone: tell the player only what their characters notice.
