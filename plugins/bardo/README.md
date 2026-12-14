# Bardo for Claude

Run a tabletop RPG as Game Master with Bardo: fair dice, your rules, kept secrets, what each character knows and a world that can move on its own, all in plain files in a campaign folder. This plugin adds the `bardo-gm` skill, which teaches Claude to run the game with the `bardo` command.

Install the plugin in Claude Code:

```
/plugin install bardo --marketplace bardo-ttrpg/bardo-cli
```

The plugin needs the `bardo` command (Node.js 22 or newer). Install it from the [Installation section of the Bardo README](https://github.com/bardo-ttrpg/bardo-cli#installation) or from [bardo.gg](https://bardo.gg). Then make a campaign folder and ask Claude to be your Game Master.

This folder is generated from the [Bardo repository](https://github.com/bardo-ttrpg/bardo-cli); its `skills/bardo-gm/SKILL.md` is written by `pnpm gen:skill`. Licence: MIT.
