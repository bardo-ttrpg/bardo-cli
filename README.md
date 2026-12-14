# Bardo

Play a tabletop RPG with the AI coding agent you already use as your Game Master.

A coding agent is an AI assistant that works on your computer and can run commands, such as Claude Code, Codex, OpenCode, Gemini CLI, Cursor or Copilot. Bardo gives it what a Game Master needs. Your agent tells the story. Bardo keeps the game fair and keeps a record of every roll and event: it rolls the dice, keeps the rules you agreed on, knows what each character has learned, hides the Game Master's secrets, keeps track of time and lets you undo.

Bardo has no AI of its own, so it needs no API key and no account. Your whole game lives in plain files in a folder on your computer.

Bardo is on npm as [`@bardo-ttrpg/cli`](https://www.npmjs.com/package/@bardo-ttrpg/cli).

[![npm version](https://img.shields.io/npm/v/@bardo-ttrpg/cli)](https://www.npmjs.com/package/@bardo-ttrpg/cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Why Bardo?

AI agents are good storytellers. A long game also needs fair dice, rules that don't drift, a memory that lasts and a clear line between what the Game Master knows and what the players know. Bardo takes care of those, so your agent can focus on the story.

- **Fair dice:** Bardo rolls the dice, not your agent. Every roll is written down with who rolled, why and what came up. Re-rolls are flagged, and undone rolls stay in the log marked `void`.
- **Your rules:** Bardo uses the rules you give it. It won't roll a check until you approve the exact rule, and it applies the results itself instead of trusting your agent to remember them.
- **Secrets stay secret:** Each character knows only what they saw or were told. Player views show only what your party knows, never the Game Master's private notes.
- **A living world:** Time passes and events happen on schedule. With the world modules on, factions, characters, weather and markets move on their own while your party is elsewhere.
- **A memory that lasts:** Your campaign is a folder of text files. Read it, edit it, back it up or keep it in Git.
- **Only what you need:** Every campaign starts small. Turn extra parts (modules) on or off as your game needs them.

Bardo is free and open source under the MIT licence, with no account, subscription or AI service of its own. Bardo sends nothing anywhere. Your agent's provider can see what your agent reads, as with anything else you use your agent for.

## Installation

### What you need

- [Node.js](https://nodejs.org/en/download) 22 or newer. The install scripts below bring their own if you don't have it.
- A coding agent that can run commands in a folder, such as Claude Code, Codex, OpenCode, Gemini CLI, Cursor or Copilot.

### The quickest way

Paste one of these into your terminal.

**macOS and Linux:**

```sh
curl -fsSL https://bardo.gg/install.sh | sh
```

**Windows (PowerShell):**

```powershell
irm https://bardo.gg/install.ps1 | iex
```

If you have Node.js 22 or newer, the scripts install Bardo with npm. If npm can't write to its usual folder, the script uses `~/.local` on macOS and Linux, so you don't need `sudo`. If you don't have Node.js, the scripts install Bardo as one program with Node.js inside, from the [latest release](https://github.com/bardo-ttrpg/bardo-cli/releases/latest), and check the download against the release's `SHA256SUMS`. On Windows it goes into `%LOCALAPPDATA%\Programs\bardo`, which is added to your PATH.

### Other ways

```sh
# npm
npm i -g @bardo-ttrpg/cli

# Homebrew (macOS and Linux; brings its own Node.js)
brew install bardo-ttrpg/tap/bardo

# pnpm
pnpm add -g @bardo-ttrpg/cli

# Bun
bun add -g @bardo-ttrpg/cli

# Try it without installing
npx @bardo-ttrpg/cli --help
```

However you install it, the command is `bardo`.

You can also download Bardo as one program from the [releases page](https://github.com/bardo-ttrpg/bardo-cli/releases): `bardo-linux-x64.tar.gz`, `bardo-linux-arm64.tar.gz`, `bardo-darwin-arm64.tar.gz`, `bardo-darwin-x64.tar.gz` and `bardo-win32-x64.zip`. Each is about 50 MB, most of it Node.js.

## Quick start

### 1. Make a campaign

```sh
bardo init the-lost-bell --name "The Lost Bell"
cd the-lost-bell
```

This makes a folder for your campaign. Inside are `bardo.json`, a short `README.md`, the Game Master guide for your agent (`AGENTS.md`, with `CLAUDE.md` and `GEMINI.md` pointing to it), `story/session-zero.md`, `story/limits.md`, and empty folders for your characters, places and rules.

`bardo init` won't fill a folder that already has files in it, so run it outside your code project: in a code project it would make a campaign folder inside it. Add `--here` when you do want the campaign in the folder you're in. With no folder name, `bardo init` uses the folder that `BARDO_CAMPAIGN` points to, if you've set it.

### 2. Play Session Zero

Every new campaign starts with Session Zero: your agent asks twelve questions, one at a time. They cover the game and its rules, the setting, the modules you want, the tone, your limits, the party, how characters are made, how dangerous it gets, whether dice are rolled in the open, the goal and length, how the story is told, and the opening scene.

Play starts once every question is answered and the story has a main quest. You can still build the world and make characters while you set up. For the modules question, give the ids of the modules your game needs (`bardo setup` lists them; `none` keeps just the core).

To try Bardo without answering everything yourself, choose no modules, leave the other questions to the Game Master and give the story a main quest:

```sh
bardo setup answer modules none
for q in game setting tone limits party characters danger dice goal narration opening; do
  bardo setup answer "$q" --you-decide
done
bardo quest add "The lost bell" --kind main --goal "Find the chapel bell and ring it again." --step "Search the inn"
bardo setup done
```

### 3. Add places and characters

Your agent can build the world from a description you give it. These are the kinds of commands it runs:

```sh
bardo add place "The Lantern Inn" --text "A low, smoky room." --gm-text "The cellar hides the bell."
bardo add character "Wren" --at the-lantern-inn --fact wits=2 --counter hp=10
bardo add npc "Sister Ide" --shown-as "a hooded pilgrim" --at the-lantern-inn --secret carries="the stolen bell"
```

### 4. Play

```sh
bardo scene
bardo roll 2d6+WITS --who wren --reason "Wren looks for the bell"
bardo record "Wren searches the cellar and finds only dust."
```

`scene` shows what the party can see. `roll` makes a fair roll and writes down why. `record` writes down what happened, and everyone there learns it.

Run commands from inside the campaign folder. From anywhere else, add `--campaign <folder>` to a command, or set `BARDO_CAMPAIGN=<folder>` for the session. If you're inside a campaign folder, that folder wins over the setting.

To see a campaign that's already being played, copy [The Salt Road](https://github.com/bardo-ttrpg/bardo-cli/tree/main/examples/the-salt-road) from this repository and run `bardo scene`, `bardo market` or `bardo world --gm` inside it.

## Using Bardo with your agent

Bardo works inside the coding agent you already use. It writes a Game Master guide into each campaign, so your agent knows to use `bardo` for rolls, moves, facts, records and secrets. The guide follows the instruction-file rules each agent documents.

Open your agent in the campaign folder and ask it to run the game. Most agents read `AGENTS.md`. Claude Code and Gemini CLI also read `CLAUDE.md` and `GEMINI.md`, which Bardo makes as pointers to the main guide. If your agent uses another file, point it to `AGENTS.md` the way its documentation describes. Your agent needs your permission to run `bardo` commands. An agent that reads more than one of these files (Crush, GitHub Copilot CLI and Antigravity can) loads the same guide more than once. That uses a little more of its memory and changes nothing else.

The guide holds what your agent needs on every turn: look at the scene, understand what you want, roll if the rules call for it, record what happened, tell the story from the results and end on what the party faces next. It tells your agent to use `bardo` for every roll, move and fact, and never to reveal secrets. Your agent reads the rest one topic at a time with `bardo guide <topic>` (for example `bardo guide rolls` or `bardo guide combat`). `bardo guide --all` prints all of it.

### Agents

Bardo works with coding agents that can run commands and read an instruction file or agent skill. The [Bardo website](https://bardo.gg/) shows these:

**Terminal and coding agents:** OpenCode, Claude Code, Codex, Grok Build, GitHub Copilot CLI, Gemini CLI, Antigravity CLI, Devin, Mistral Vibe, Kimi Code, Rovo Dev, Pi and Hermes Agent.

**Editors and developer tools:** Cursor, Cline, Windsurf, Roo Code, Kilo Code, Amp, Kiro, Warp, Zed, Replit, Trae, Droid, Augment, Goose, OpenHands, Crush and Continue.

That's not the full list. Any agent that can run commands and follow `AGENTS.md` or agent skills can work with Bardo.

### Add the `bardo-gm` skill

Install Bardo first. The `bardo` command and the `bardo-gm` skill are two separate things: the command runs the campaign, and the skill teaches your agent how to use it. The skill is in this repository and the npm package, in [`skills/bardo-gm`](https://github.com/bardo-ttrpg/bardo-cli/tree/main/skills/bardo-gm). It's short: it holds the hard rules and has your agent run `bardo guide` for the rest.

| Agent                                                                                                  | Add the `bardo-gm` skill                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Claude Code**                                                                                        | `/plugin install bardo --marketplace bardo-ttrpg/bardo-cli` (Claude Code 2.1.275 or later). On earlier versions: `/plugin marketplace add bardo-ttrpg/bardo-cli`, then `/plugin install bardo@bardo-ttrpg`. |
| **Codex**                                                                                              | `codex plugin marketplace add bardo-ttrpg/bardo-cli`, then install Bardo from the plugin list.                                                                                                              |
| **GitHub Copilot CLI**                                                                                 | `copilot plugin marketplace add bardo-ttrpg/bardo-cli`, then `copilot plugin install bardo@bardo-ttrpg`.                                                                                                    |
| **Gemini CLI**                                                                                         | `gemini extensions install https://github.com/bardo-ttrpg/bardo-cli`                                                                                                                                        |
| **Antigravity CLI**                                                                                    | `agy plugin install https://github.com/bardo-ttrpg/bardo-cli`                                                                                                                                               |
| **Other agents that read skills** (Cursor, OpenCode, Amp, Goose, Cline, Windsurf, Kiro, Warp and more) | `npx skills add bardo-ttrpg/bardo-cli --skill bardo-gm`                                                                                                                                                     |

You can also copy the `skills/bardo-gm` folder into your agent's skills folder. For Claude Code, that's `~/.claude/skills/`. The skill can then offer to run `bardo init` when you start in a folder with no campaign yet.

### Play in a chat app (MCP)

Bardo also comes as an MCP server, `@bardo-ttrpg/mcp`: a small add-on that lets chat apps use Bardo, with no terminal. In Claude Desktop, download [`bardo.mcpb`](https://github.com/bardo-ttrpg/bardo-cli/releases/latest/download/bardo.mcpb) and open it. Claude Desktop runs it with its own Node.js. Other apps, including Cursor, VS Code, Windsurf, Goose and LM Studio, can add it in their MCP settings. See [`packages/mcp`](https://github.com/bardo-ttrpg/bardo-cli/tree/main/packages/mcp) for how.

You don't need the MCP server to use the `bardo` command.

### Only open campaigns you trust

**A campaign from someone else can change how your agent behaves.** Your agent, not Bardo, loads its own files from the folder you open it in: instructions (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`), settings that can run commands (`.claude/settings.json`), MCP servers (`.mcp.json`) and other agent settings (`.codex/`, `.gemini/`, `opencode.json`). Bardo writes its own `AGENTS.md`, `CLAUDE.md` and `GEMINI.md`, but a shared campaign can hold anything. Only open a shared campaign from someone you trust, or check those files first.

## What Bardo does

Your agent tells the story. Bardo takes care of the rules, the records and the world around it: Session Zero, safety tools, fair dice and the oracle, your own rules, secrets, a world that can move on its own, gear and markets, quests, fights and a record of what happened.

[See every feature](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/features.md), one section each.

## Undo

```sh
bardo undo --gm
```

Undo is a Game Master command: it needs `--gm`, like other Game Master changes, and it answers with the Game Master's view. It takes back the latest event: its file changes, the clock, the fight, anything planned and how long conditions last. Dice rolls aren't deleted. They stay in the log marked `void`, so undo is never a free re-roll. Use `bardo history` to see what happened.

## Your files are the game

A campaign is a folder of Markdown files you can open and read. No hidden database, nothing locked away.

```text
campaign/
├── bardo.json          # Campaign format, active modules, party and house style
├── AGENTS.md           # Game Master guide written for the agent
├── CLAUDE.md           # Points to AGENTS.md
├── GEMINI.md           # Points to AGENTS.md
├── characters/         # Player characters
├── npcs/               # Non-player characters
├── places/             # Places and routes
├── things/             # Items and other things
├── factions/           # Factions (when used)
├── rules/              # Rules in your own words and world data
│   └── world/          # World pack, calendar and generated world
├── tables/             # Campaign random tables
├── knowledge/          # What each character knows
├── sessions/           # Session logs, one per day of play
├── handouts/           # Player handouts (players module)
├── story/              # Session Zero, limits, players, quests, threads and clues
└── .bardo/             # Internal history, dice log and undo images
```

- `bardo.json` holds the campaign format, the modules that are on, the name, the party and the house style.
- `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` are your agent's instructions. Add your own under `## Your notes` at the end of `AGENTS.md`; Bardo keeps them when it rewrites the guide.
- `rules/` holds the rules of play in your own words. `rules/world/` holds the world pack, the calendar and the generated world.
- `story/` holds the Session Zero answers (`session-zero.md`), the limits (`limits.md`), the players at the table (`players.md`), the quests (`quests.md`), and one file for each thread (`threads/`), clue (`clues/`) and session with its recap (`sessions/`).
- `.bardo/` holds Bardo's own history, dice log and undo images. Don't edit it by hand.

The campaign folder is your save game, so keep it in Git or another backup. After editing a file by hand, run `bardo check` to see whether the campaign is still in good shape, and `bardo check --accept` to have Bardo take in your changes.

Never delete `.bardo/state.json`. Bardo can't rebuild it, and without it the campaign refuses every command until the file is back.

## The Salt Road example campaign

[The Salt Road](https://github.com/bardo-ttrpg/bardo-cli/tree/main/examples/the-salt-road) is a ready-made campaign built with Bardo's own commands. It has a finished Session Zero, a living world, a market with its own money, a faction with countdowns, a character profile, a first session log and several days of the world moving on its own. Copy it to look around or as a starting point. For a real game, start with `bardo init` instead: every copy of the example shares the same campaign key (in `.bardo/state.json`), and that key is public.

## Contributing and security

- **Contributing:** See [CONTRIBUTING.md](https://github.com/bardo-ttrpg/bardo-cli/blob/main/CONTRIBUTING.md).
- **Security:** Report problems privately through [SECURITY.md](https://github.com/bardo-ttrpg/bardo-cli/blob/main/SECURITY.md).
- **Changes:** See [CHANGELOG.md](https://github.com/bardo-ttrpg/bardo-cli/blob/main/CHANGELOG.md).

## Licence

MIT
