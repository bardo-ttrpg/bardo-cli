---
name: new-game
description: Starts a new Bardo tabletop RPG campaign. Installs Bardo if it is missing, makes the campaign folder and begins session zero.
disable-model-invocation: true
argument-hint: "[campaign name]"
allowed-tools: Bash(bardo *)
---

Start a new Bardo game with the player. Keep every message to the player short and friendly, with no jargon.

1. Run `bardo --version`. If it prints a version, go to step 3.
2. Install Bardo, with these sub-steps in order:
   1. Tell the player in one plain sentence what you will run and why: "I'll install Bardo, the free program that keeps this game's dice and secrets on your computer; OK?" Wait for their yes.
   2. Tell the player in one plain line that Claude Code will show a box asking to allow the download, and that they should choose Allow if they agree.
   3. Run the official installer from https://bardo.gg:
      - macOS, Linux and WSL: `https://bardo.gg/install.sh` (fetch it with `curl -fsSL`, run it with `sh`).
      - Windows PowerShell: `https://bardo.gg/install.ps1` (fetch it with `irm`, run it with `iex`).
   4. Run `bardo --version` again. If `bardo` is still not found, use the full path the installer printed, if there is one. Otherwise ask the player to quit and reopen Claude Code, then run `/bardo:new-game` again.
3. Ask the player one question: what is the campaign called? When `$ARGUMENTS` holds a name, use it and skip the question.
4. Clean the name: drop any newline, and replace each `'` with `’` (so O'Brien stays readable). Make the folder slug from it with lowercase letters, digits and hyphens only. If the slug comes out empty, ask the player for a name with letters in it.
5. Run `bardo init <slug> --name '<name>'`, with the name in single quotes, in the current folder (on Windows, run it in PowerShell). Then cd into the new folder and keep going there. Tell the player the folder's full path.
6. Read the whole guide with `bardo guide`: this session has not loaded the campaign's own copy, so it holds the hard rules. Then begin Session Zero with `bardo setup`: ask the player one question at a time, as it says.
7. When Session Zero is done, tell the player: "Next time, open Claude Code in <full path>."
