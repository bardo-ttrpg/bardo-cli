# Bardo

Play a tabletop RPG with the AI coding agent you already use as your Game Master.

A coding agent is an AI assistant that works on your computer and can run commands, such as Claude Code, Codex, OpenCode, Gemini CLI, Cursor or Copilot. Bardo gives it what a Game Master needs. Your agent tells the story. Bardo keeps the game fair and keeps a record of every roll and event: it rolls the dice, keeps the rules you agreed on, knows what each character has learned, hides the Game Master's secrets, keeps track of time and lets you undo.

Bardo has no AI of its own, so it needs no API key and no account. Your whole game lives in plain files in a folder on your computer.

[![npm version](https://img.shields.io/npm/v/@bardo-ttrpg/cli)](https://www.npmjs.com/package/@bardo-ttrpg/cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Installation

Paste this sentence into your coding agent (Claude Code, Codex, OpenCode or any other):

```text
Install Bardo from bardo.gg/start.md and start a new game with me.
```

Your agent reads the steps there, installs Bardo, asks what your campaign is called, makes the campaign and starts Session Zero with you. If it asks to allow a command, choose Allow if you agree. You do not need to know any terminal commands.

New to this? See [your first game in 3 minutes](https://bardo.gg/first-game).

In Claude Code, you can also install the plugin and run `/bardo:new-game`: see [Add the `bardo-gm` skill](#add-the-bardo-gm-skill).

## Do it yourself

You need a coding agent that can run commands in a folder. Paste one of these into your terminal.

**macOS and Linux:**

```sh
curl -fsSL https://bardo.gg/install.sh | sh
```

**Windows (PowerShell):**

```powershell
irm https://bardo.gg/install.ps1 | iex
```

Or use npm (Node.js 22 or newer): `npm i -g @bardo-ttrpg/cli`, or pnpm: `pnpm add -g @bardo-ttrpg/cli`. Also: Homebrew `brew install bardo-ttrpg/tap/bardo`, Bun `bun add -g @bardo-ttrpg/cli`, or try it without installing with `npx @bardo-ttrpg/cli --help`. There is also a single download. See [every way to install](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/install.md). However you install it, the command is `bardo`.

Then make a campaign. In a terminal, `bardo init` asks what your campaign is called and makes the folder:

```sh
bardo init
```

Scripts and agents can name it instead, and then go into its folder:

```sh
bardo init the-lost-bell --name "The Lost Bell"
cd the-lost-bell
```

Open the folder with your agent and ask it to be your Game Master. It runs Session Zero with you.

Want to see the commands work without an agent? See [Try it by hand](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/campaigns.md#try-it-by-hand).

## Using Bardo with your agent

Open your agent in the campaign folder and ask it to run the game. Bardo writes a Game Master guide into each campaign (`AGENTS.md`, with `CLAUDE.md` and `GEMINI.md` pointing to it), so your agent knows to use `bardo` for rolls, moves, facts, records and secrets. `bardo init` lets your agent run `bardo` commands (and nothing else) without asking each time; the docs say how to turn that off. See [Bardo and your agent](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/agents.md) for the agents it works with and the instruction files.

### Add the `bardo-gm` skill

Install Bardo first. The `bardo` command runs the campaign, and the `bardo-gm` skill teaches your agent how to use it. The skills are in [`skills`](https://github.com/bardo-ttrpg/bardo-cli/tree/main/skills): `bardo-gm` is the one to start with, and it works alone. Six short task skills (`bardo-new-campaign`, `bardo-session-zero`, `bardo-play-turn`, `bardo-rolls-and-rules`, `bardo-secrets`, `bardo-end-session`) go with it where the agent installs from this repository's `skills` folder.

| Agent                                                                                                                               | Add the `bardo-gm` skill                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Claude Code**                                                                                                                     | `/plugin install bardo --marketplace bardo-ttrpg/bardo-cli`                                              |
| **Codex**                                                                                                                           | `codex plugin marketplace add bardo-ttrpg/bardo-cli`, then install Bardo from the plugin list.           |
| **GitHub Copilot CLI**                                                                                                              | `copilot plugin marketplace add bardo-ttrpg/bardo-cli`, then `copilot plugin install bardo@bardo-ttrpg`. |
| **Other agents that read skills** (Cursor, OpenCode, Gemini CLI, Antigravity CLI, Amp, Goose, Cline, Windsurf, Kiro, Warp and more) | `npx skills add bardo-ttrpg/bardo-cli --skill 'bardo-*'`                                                 |

More ways to add the skill, and how to use Bardo in a chat app, are in [Bardo and your agent](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/agents.md). Only open a campaign someone else made if you trust them: see [Only open campaigns you trust](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/agents.md#only-open-campaigns-you-trust).

### Play in a chat app: the MCP server

Bardo is also an MCP server (Model Context Protocol), [`@bardo-ttrpg/mcp`](https://github.com/bardo-ttrpg/bardo-cli/tree/main/packages/mcp), for chat apps that run local MCP servers, such as Claude Desktop, Cline, Cursor, VS Code, Windsurf, Zed, Goose and LM Studio. It gives the AI two tools: `campaigns` lists your campaigns, and `bardo` runs one Bardo command in one of them. Add it to the app's MCP settings (Node.js 22 or newer):

```json
{
  "mcpServers": {
    "bardo": {
      "command": "npx",
      "args": ["-y", "@bardo-ttrpg/mcp"]
    }
  }
}
```

Claude Desktop can also install it in one click from [`bardo.mcpb`](https://github.com/bardo-ttrpg/bardo-cli/releases/latest/download/bardo.mcpb). The [MCP server's README](https://github.com/bardo-ttrpg/bardo-cli/tree/main/packages/mcp#readme) says where your campaigns are kept and how your secrets stay safe.

## More

- [What Bardo does](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/features.md): every feature, one section each.
- [Install Bardo](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/install.md): every way to install it, and how the scripts work.
- [Bardo and your agent](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/agents.md): agents, instruction files, the skill, `bardo play`, chat apps and safety.
- [Your campaign](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/campaigns.md): Session Zero, undo, the campaign folder and the Salt Road example.
- [Contributing](https://github.com/bardo-ttrpg/bardo-cli/blob/main/CONTRIBUTING.md), [security](https://github.com/bardo-ttrpg/bardo-cli/blob/main/SECURITY.md) and [changes](https://github.com/bardo-ttrpg/bardo-cli/blob/main/CHANGELOG.md).

## Licence

MIT. Free and open source, with no account or subscription.
