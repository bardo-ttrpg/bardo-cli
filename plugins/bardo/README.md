# Bardo for Claude

Run a tabletop RPG as Game Master with Bardo: fair dice, your rules, kept secrets, what each character knows and a world that can move on its own, all in plain files in a campaign folder. This plugin adds the `bardo-gm` skill, which teaches Claude to run the game with the `bardo` command.

Install the plugin in Claude Code:

```
/plugin install bardo --marketplace bardo-ttrpg/bardo-cli
```

Then type `/bardo:new-game`. It installs the `bardo` program if your computer does not have it yet (after telling you what it will run and waiting for your yes), asks what your campaign is called, makes the campaign folder and starts Session Zero, where you and Claude decide what the game is. You do not need to know any terminal commands.

Using Codex or Copilot CLI? They load the same skill, but not this command: ask the agent to "start a new Bardo game", and the `bardo-gm` skill walks it through the same steps. To add the skill there, see [Bardo and your agent](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/agents.md).

This folder is generated from the [Bardo repository](https://github.com/bardo-ttrpg/bardo-cli); its `skills/bardo-gm/SKILL.md` is written by `pnpm gen:skill`. Licence: MIT.
