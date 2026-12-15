---
name: bardo-new-campaign
description: Starts a new Bardo tabletop RPG campaign. Installs the bardo command with the player's yes, runs bardo init, then hands over to session zero. Use when the player wants a new Bardo game and no bardo.json exists.
license: MIT
---

# Start a new Bardo campaign

## Hard rules, short form

1. Change state only with plain `bardo` commands, one at a time.
2. Narrate dice only from `bardo roll`; where the game has no rule, ask the player.
3. Keep hidden what the party has not learned. Never quote `--gm` or `--gm-reply` output, and name an unlearned NPC only by its `shown_as`.
4. Never act, speak or think for the player's characters.
5. Hold session zero first and keep to the limits. If anyone asks to stop, run `bardo pause` at once.

Full text: skill `bardo-gm`, or run `bardo guide`.

## Steps

1. Run `bardo --version`. Done when it prints a version; if there is no `bardo` command, do step 2 first.
2. Install Bardo: Tell the player in one plain sentence that you will install Bardo, and wait for their yes. Then run the official installer and check `bardo --version`:
   - macOS, Linux and WSL: `curl -fsSL https://bardo.gg/install.sh | sh`
   - Windows PowerShell: `irm https://bardo.gg/install.ps1 | iex`
3. Ask the player one question: what is the campaign called? Done when you have a name. Clean it: drop any newline, and turn each `'` into `’`. Make the folder name (the slug) from it with lowercase letters, digits and hyphens only; if it comes out empty, ask for a name with letters in it.
4. Run `bardo init <slug> --name '<name>'` in the current folder, with the name in single quotes. Done when it prints that it created the campaign. Then work inside the new folder (or add `--campaign <dir>`).
5. Tell the player the folder's full path, and that next time they open their agent there.
6. Hold session zero: skill `bardo-session-zero`, or `bardo guide session-zero`. Done when the player has the first setup question.
