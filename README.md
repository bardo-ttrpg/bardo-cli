# Bardo

Play a tabletop RPG with the AI coding agent you already use as your Game Master.

A coding agent is an AI assistant that works on your computer and can run commands, such as Claude Code, Codex, OpenCode, Gemini CLI, Cursor or Copilot. Bardo gives it what a Game Master needs. Your agent tells the story. Bardo keeps the game fair and keeps a record of every roll and event: it rolls the dice, keeps the rules you agreed on, knows what each character has learned, hides the Game Master's secrets, keeps track of time and lets you undo.

Bardo has no AI of its own, so it needs no API key and no account. Your whole game lives in plain files in a folder on your computer.

Bardo is on npm as [`@bardo-ttrpg/cli`](https://www.npmjs.com/package/@bardo-ttrpg/cli).

[![npm version](https://img.shields.io/npm/v/@bardo-ttrpg/cli)](https://www.npmjs.com/package/@bardo-ttrpg/cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Installation

You need a coding agent that can run commands in a folder. Paste one of these into your terminal.

**macOS and Linux:**

```sh
curl -fsSL https://bardo.gg/install.sh | sh
```

**Windows (PowerShell):**

```powershell
irm https://bardo.gg/install.ps1 | iex
```

Or use npm (Node.js 22 or newer): `npm i -g @bardo-ttrpg/cli`, or pnpm: `pnpm add -g @bardo-ttrpg/cli`. There is also Homebrew, Bun and a single download. See [every way to install](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/install.md). However you install it, the command is `bardo`.

## Quick start

Make a campaign:

```sh
bardo init the-lost-bell --name "The Lost Bell"
cd the-lost-bell
```

Every new campaign starts with Session Zero: your agent asks twelve questions, one at a time. To try Bardo without answering them yourself, choose no modules, leave the rest to the Game Master and give the story a main quest:

```sh
bardo setup answer modules none
for q in game setting tone limits party characters danger dice goal narration opening; do
  bardo setup answer "$q" --you-decide
done
bardo quest add "The lost bell" --kind main --goal "Find the chapel bell and ring it again." --step "Search the inn"
bardo setup done
```

Add a place and a character, then play. Your agent runs commands like these for you:

```sh
bardo add place "The Lantern Inn" --text "A low, smoky room." --gm-text "The cellar hides the bell."
bardo add character "Wren" --at the-lantern-inn --fact wits=2 --counter hp=10
bardo scene
bardo roll 2d6+WITS --who wren --reason "Wren looks for the bell"
bardo record "Wren searches the cellar and finds only dust."
```

`scene` shows what the party can see. `roll` makes a fair roll and writes down why. `record` writes down what happened, and everyone there learns it. Run commands from inside the campaign folder. More in [Your campaign](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/campaigns.md).

## Using Bardo with your agent

Open your agent in the campaign folder and ask it to run the game. Bardo writes a Game Master guide into each campaign (`AGENTS.md`, with `CLAUDE.md` and `GEMINI.md` pointing to it), so your agent knows to use `bardo` for rolls, moves, facts, records and secrets. Your agent needs your permission to run `bardo` commands. See [Bardo and your agent](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/agents.md) for the agents it works with and the instruction files.

### Add the `bardo-gm` skill

Install Bardo first. The `bardo` command runs the campaign, and the `bardo-gm` skill teaches your agent how to use it. The skill is in [`skills/bardo-gm`](https://github.com/bardo-ttrpg/bardo-cli/tree/main/skills/bardo-gm).

| Agent                                                                                                                               | Add the `bardo-gm` skill                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Claude Code**                                                                                                                     | `/plugin install bardo --marketplace bardo-ttrpg/bardo-cli` (Claude Code 2.1.275 or later). On earlier versions: `/plugin marketplace add bardo-ttrpg/bardo-cli`, then `/plugin install bardo@bardo-ttrpg`. |
| **Codex**                                                                                                                           | `codex plugin marketplace add bardo-ttrpg/bardo-cli`, then install Bardo from the plugin list.                                                                                                              |
| **GitHub Copilot CLI**                                                                                                              | `copilot plugin marketplace add bardo-ttrpg/bardo-cli`, then `copilot plugin install bardo@bardo-ttrpg`.                                                                                                    |
| **Other agents that read skills** (Cursor, OpenCode, Gemini CLI, Antigravity CLI, Amp, Goose, Cline, Windsurf, Kiro, Warp and more) | `npx skills add bardo-ttrpg/bardo-cli --skill bardo-gm`                                                                                                                                                     |

More ways to add the skill, and how to use Bardo in a chat app, are in [Bardo and your agent](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/agents.md). Only open a campaign someone else made if you trust them: see [Only open campaigns you trust](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/agents.md#only-open-campaigns-you-trust).

## More

- [What Bardo does](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/features.md): every feature, one section each.
- [Install Bardo](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/install.md): every way to install it, and how the scripts work.
- [Bardo and your agent](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/agents.md): agents, instruction files, the skill, chat apps and safety.
- [Your campaign](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/campaigns.md): Session Zero, undo, the campaign folder and the Salt Road example.
- [Contributing](https://github.com/bardo-ttrpg/bardo-cli/blob/main/CONTRIBUTING.md), [security](https://github.com/bardo-ttrpg/bardo-cli/blob/main/SECURITY.md) and [changes](https://github.com/bardo-ttrpg/bardo-cli/blob/main/CHANGELOG.md).

## Licence

MIT. Free and open source, with no account or subscription.
