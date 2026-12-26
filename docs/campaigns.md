# Your campaign

This page goes deeper than the README's "Do it yourself" section: what `bardo init` makes, how Session Zero goes, undo, what is in the campaign folder, and the example campaign.

## Make a campaign

This makes a folder for your campaign. Inside are `bardo.json`, a short `README.md`, the Game Master guide for your agent (`AGENTS.md`, with `CLAUDE.md` and `GEMINI.md` pointing to it), `story/session-zero.md`, `story/limits.md`, and empty folders for your characters, places and rules.

In a terminal, `bardo init` with no arguments asks "What's your campaign called?", makes a folder named after your answer ("The Lost Bell" becomes `the-lost-bell`) and says the next step: open that folder with your agent and ask it to be your Game Master. Without a terminal, or with a folder name, `bardo init` takes its arguments as before: `bardo init the-lost-bell --name "The Lost Bell"`.

It also lets your agent run `bardo` commands without asking each time, and nothing else (see [Bardo and your agent](agents.md#commands-bardo-lets-your-agent-run)).

`bardo init` won't fill a folder that already has files in it, so run it outside your code project: in a code project it would make a campaign folder inside it. Add `--here` when you do want the campaign in the folder you're in. With no folder name, `bardo init` uses the folder that `BARDO_CAMPAIGN` points to, if you've set it.

## Play Session Zero

Every new campaign starts with Session Zero: your agent asks thirteen questions, one at a time. They cover the game and its rules, the setting, the modules you want, the tone, your limits, a content rating, the party, how characters are made, how dangerous it gets, whether dice are rolled in the open, the goal and length, how the story is told, and the opening scene.

Play starts once every question is answered and the story has a main quest. You can still build the world and make characters while you set up. For the modules question, give the ids of the modules your game needs (`bardo setup` lists them; `none` keeps just the core).

## Try it by hand

To try Bardo without an agent, or without answering every Session Zero question yourself, choose no modules, leave the rest to the Game Master and give the story a main quest:

```sh
bardo init the-lost-bell --name "The Lost Bell"
cd the-lost-bell
bardo setup answer modules none
for q in game setting tone limits content party characters danger dice goal narration opening; do
  bardo setup answer "$q" --you-decide
done
bardo quest add "The lost bell" --kind main --goal "Find the chapel bell and ring it again." --step "Search the inn"
bardo setup done
```

Then add a place and a character, and play. Your agent runs commands like these for you:

```sh
bardo add place "The Lantern Inn" --text "A low, smoky room." --gm-text "The cellar hides the bell."
bardo add character "Wren" --at the-lantern-inn --fact wits=2 --counter hp=10
bardo scene
bardo roll 2d6+WITS --who wren --reason "Wren looks for the bell"
bardo record "Wren searches the cellar and finds only dust."
```

## Play

`scene` shows what the party can see. `roll` makes a fair roll and writes down why. `record` writes down what happened, and everyone there learns it.

Run commands from inside the campaign folder. From anywhere else, add `--campaign <folder>` to a command, or set `BARDO_CAMPAIGN=<folder>` for the session. If you're inside a campaign folder, that folder wins over the setting.

To see a campaign that's already being played, copy [The Salt Road](https://github.com/bardo-ttrpg/bardo-cli/tree/main/examples/the-salt-road) from this repository and run `bardo scene`, `bardo market` or `bardo world --gm` inside it.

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
├── knowledge/          # What each character knows (ADR 0009)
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

A full backup is a copy of the whole campaign folder, `.bardo/` included, made while no command is running. To restore it, move the damaged folder aside, copy the backup back in its place and run `bardo check`.

Never delete `.bardo/state.json`. Bardo can't rebuild it, and without it the campaign refuses every command until the file is back.

## The Salt Road example campaign

[The Salt Road](https://github.com/bardo-ttrpg/bardo-cli/tree/main/examples/the-salt-road) is a ready-made campaign built with Bardo's own commands. It has a finished Session Zero, a living world, a market with its own money, a faction with countdowns, a character profile, a first session log and several days of the world moving on its own. Copy it to look around or as a starting point. For a real game, start with `bardo init` instead: every copy of the example shares the same campaign key (in `.bardo/state.json`), and that key is public.
