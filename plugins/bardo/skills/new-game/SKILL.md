---
name: new-game
description: Starts a new Bardo tabletop RPG campaign. Installs Bardo if it is missing, makes the campaign folder and begins session zero.
disable-model-invocation: true
argument-hint: "[campaign name]"
allowed-tools: Bash(bardo *)
---

Start a new Bardo game with the player. Keep every message to the player short and friendly, with no jargon.

1. Run `bardo --version`. If it prints a version, go to step 3.
2. Bardo is missing. Tell the player in one plain sentence what you will run and why: "I'll install Bardo, the free program that keeps this game's dice and secrets on your computer; OK?" Wait for their yes. Then run the official installer from https://bardo.gg: `https://bardo.gg/install.sh` on macOS, Linux and WSL (fetch it with `curl -fsSL` and run it with `sh`), or `https://bardo.gg/install.ps1` in Windows PowerShell (fetch it with `irm` and run it with `iex`). Run `bardo --version` again. If the shell cannot find `bardo` yet, use the full path the installer printed.
3. Ask the player one question: what is the campaign called? When `$ARGUMENTS` holds a name, use it and skip the question.
4. Make a lowercase slug from the name (words joined with `-`) and run `bardo init <slug> --name "<name>"` in the current folder. If that folder is not one the player would choose to keep games in, say where you are making it first. Then work inside the new folder.
5. Read the guide with `bardo guide --without-hard-rules`, then begin Session Zero with `bardo setup`: ask the player one question at a time, as it says.
6. When Session Zero is done, tell the player that opening Claude Code in this folder next time lets them play again.
