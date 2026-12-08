# Bardo

Bardo turns any coding agent that can run commands into a tabletop RPG Game Master.

The agent tells the story. Bardo is the referee and the memory: it rolls the dice fairly, keeps the rules you agreed, remembers what each character knows, hides what the GM keeps secret, runs the clock and lets you undo. Bardo calls no AI of its own, so it needs no API key and no account. Everything lives in plain files in a folder on your computer.

Bardo is available on npm as [`@bardo-ttrpg/cli`](https://www.npmjs.com/package/@bardo-ttrpg/cli).

[![npm version](https://img.shields.io/npm/v/@bardo-ttrpg/cli)](https://www.npmjs.com/package/@bardo-ttrpg/cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Why Bardo?

AI agents are good at narration, but a long-running game also needs consistent rules, fair dice, a reliable memory and a clear boundary between what the GM knows and what the party knows. Bardo separates those responsibilities.

- **Fairness:** Bardo rolls the dice, not the agent. Every roll is logged with who rolled, why and every face. Re-rolls are flagged, and undone rolls remain in the log as `void`.
- **Agreed rules:** Bardo uses the rules you provide. A check is not rolled until you approve the exact rule being used, and Bardo applies the approved effects rather than leaving the agent to remember them.
- **Kept secrets:** Each character has their own knowledge and perception. Player-facing views show what the party knows, not the GM's private notes or events no one witnessed.
- **A living world:** The clock, scheduled events, factions, NPCs, weather and markets can move forward while the party is elsewhere.
- **A memory that lasts:** The campaign is a folder of plain-text files. Read it, edit it, back it up or keep it in Git.
- **Only what you need:** Every campaign has a small core. Turn modules on or off as the game calls for them.

Bardo is free and open source under the MIT licence. It has no account, subscription or AI service of its own. Bardo itself sends nothing anywhere; your agent's provider can see the information the agent reads, as with any coding-agent workflow.

## Installation

### Requirements

- Node.js 22 or newer, unless you use an installer that includes Node.js.
- A coding agent that can run commands in a folder.

### Quick install

**macOS / Linux:**

```sh
curl -fsSL https://bardo.gg/install.sh | sh
```

**Windows (PowerShell):**

```powershell
irm https://bardo.gg/install.ps1 | iex
```

With Node.js 22 or newer, the install scripts use npm. If npm cannot write to its global folder, the installer uses `~/.local` on macOS/Linux and does not need `sudo`. Without Node.js, the scripts install Bardo as a standalone program with Node.js included.

### Alternative methods

```sh
# npm
npm i -g @bardo-ttrpg/cli

# Homebrew (macOS / Linux; includes Node.js)
brew install bardo-ttrpg/tap/bardo

# pnpm
pnpm add -g @bardo-ttrpg/cli

# Bun
bun add -g @bardo-ttrpg/cli

# Try it without installing
npx @bardo-ttrpg/cli --help
```

The command is `bardo`.

Standalone downloads are also available from the [releases page](https://github.com/bardo-ttrpg/bardo-cli/releases): Linux x64 and ARM64, macOS Intel and Apple silicon, and Windows x64.

## Quick start

### 1. Create a campaign

```sh
bardo init the-lost-bell --name "The Lost Bell"
cd the-lost-bell
```

This creates a campaign folder with `bardo.json`, a short `README.md`, the agent guide (`AGENTS.md`, with `CLAUDE.md` and `GEMINI.md` pointing to it), Session Zero and safety files, and the folders for your campaign's characters, places and rules.

`bardo init` refuses to use a folder that already contains files, so a campaign does not end up in a code project or your home folder by accident. Use `--here` when you intentionally want to create a campaign in the current folder.

### 2. Complete Session Zero

A new campaign begins with Session Zero. Your agent asks twelve foundational questions, one at a time: the game and rules, setting, modules, tone, limits, party, character creation, danger, dice, the goal and length, narration, and the opening scene.

Bardo waits to start play until the questions are answered and a main quest exists. You can still build the world and create characters while setup is in progress. To try Bardo without answering everything yourself:

```sh
bardo setup answer modules none
for q in game setting tone limits party characters danger dice goal narration opening; do
  bardo setup answer "$q" --you-decide
done
bardo quest add "The lost bell" --kind main --goal "Find the chapel bell and ring it again." --step "Search the inn"
bardo setup done
```

### 3. Add places and characters

Your agent can build the world from a description. These are examples of the commands it uses:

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

`scene` shows what the party can see. `roll` makes a fair roll and logs its reason. `record` writes down what happened, and the people present learn it.

Run commands from inside the campaign folder. From elsewhere, use `--campaign <folder>` with a command, or set `BARDO_CAMPAIGN=<folder>` for the session. The folder you are in takes precedence over the environment variable.

## Agent integration

Bardo is designed to work inside the coding agent you already use. It writes a Game Master guide into each campaign so the agent knows how to use `bardo` for rolls, movement, facts, records and secrets. The guide follows the instruction-file conventions documented by each agent.

Most agents read `AGENTS.md`. Claude Code and Gemini CLI also read `CLAUDE.md` and `GEMINI.md`, which Bardo creates as pointers to the main guide. If your agent uses another convention, point it to `AGENTS.md` as its documentation describes. The agent needs permission to run `bardo` commands.

### Agents

Bardo works with coding agents that can run commands and read an instruction file or agent skill. The [Bardo website](https://bardo.gg/) currently displays these agents:

**CLI and coding agents:** OpenCode, Claude Code, Codex, Grok Build, GitHub Copilot CLI, Gemini CLI, Antigravity CLI, Devin, Mistral Vibe, Kimi Code, Rovo Dev, Pi and Hermes Agent.

**Editors and developer environments:** Cursor, Cline, Windsurf, Roo Code, Kilo Code, Amp, Kiro, Warp, Zed, Replit, Trae, Droid, Augment, Goose, OpenHands, Crush and Continue.

The list is not exhaustive. Any agent that can run commands and follow `AGENTS.md` or agent skills can work with Bardo.

### Install the `bardo-gm` skill

Install Bardo first. The `bardo` command and the `bardo-gm` skill are separate: the command provides the campaign system, and the skill teaches the agent how to run it. The skill is available in the repository and npm package.

| Agent | Install the `bardo-gm` skill |
| --- | --- |
| **Claude Code** | `/plugin install bardo --marketplace bardo-ttrpg/bardo-cli` (Claude Code 2.1.275 or later). For earlier versions: `/plugin marketplace add bardo-ttrpg/bardo-cli`, then `/plugin install bardo@bardo-ttrpg`. |
| **Codex** | `codex plugin marketplace add bardo-ttrpg/bardo-cli`, then install Bardo from the plugin list. |
| **GitHub Copilot CLI** | `copilot plugin marketplace add bardo-ttrpg/bardo-cli`, then `copilot plugin install bardo@bardo-ttrpg`. |
| **Gemini CLI** | `gemini extensions install https://github.com/bardo-ttrpg/bardo-cli` |
| **Antigravity CLI** | `agy plugin install https://github.com/bardo-ttrpg/bardo-cli` |
| **Other agents that read skills** | `npx skills add bardo-ttrpg/bardo-cli --skill bardo-gm` |

You can also copy the `skills/bardo-gm` folder into your agent's skills directory. For Claude Code, that is `~/.claude/skills/`. The skill can then offer to run `bardo init` when you start from a folder that does not have a campaign yet.

### MCP support

Bardo is also available as a separate MCP server package, `@bardo-ttrpg/mcp`, for apps that support local MCP servers. In Claude Desktop, download `bardo.mcpb` from the [releases page](https://github.com/bardo-ttrpg/bardo-cli/releases) and open it. Claude Desktop runs it with its own Node.js. Other apps, including Cursor, VS Code, Windsurf, Goose and LM Studio, can use it through their MCP settings. See [`packages/mcp`](https://github.com/bardo-ttrpg/bardo-cli/tree/main/packages/mcp) for details.

The MCP server is optional. The `bardo` command does not need it.

## What Bardo does

Your agent tells the story. Bardo takes care of the rules, the records and the world around it.

### Before the game: Session Zero

- **A game built around your table:** Before the first scene, your agent asks how you want to play: the game and its rules, the setting and genre, the modules you need, tone, limits, party, character creation, difficulty and danger, dice visibility, the length and goal, narration style and opening scene.
- **One question at a time:** The agent can add questions of its own. You can answer any question with `you decide` and leave it to the GM.
- **A real start gate:** Gameplay waits until every question is answered and a main quest exists. World-building and character creation remain available during setup.
- **A record of your choices:** Answers are kept in the campaign. Your limits appear at the top of every scene and every session brief.

### Safety and table management

- **Lines and veils:** Limits are a list anyone can add to at any time. Lines are things that never appear; veils are things that stay off-screen. They are shown in every scene and brief.
- **The X-card:** Anyone can stop play with `bardo pause`. Nothing moves on until the table is ready. You can rewind, skip past the moment or add a limit first, and nobody has to explain why.
- **A safety check:** `bardo check` warns the agent when something it wrote uses a word from one of your lines. It is a safety net, not a guarantee.

### Several players (module)

- Bardo knows which player controls which character. Player names stay out of the story.
- **The spotlight:** Bardo counts what each player's characters did during the session and tells the agent who has had the least time in the action, so quieter players get a turn too.
- **Handouts:** Send a note, letter or secret to one player alone. Only that player's characters learn what it says; everyone else sees only that a handout was given.

### Languages (module)

- Each people in the world speaks its own language, built from its own sounds and a few hundred common words. The words stay consistent from session to session.
- Bardo tracks who speaks which language. If someone speaks a language the characters do not know, they hear that something was said, and which language it was if they know of it, but they do not understand the words. Once a character learns the language, they can understand it.

### Characters that grow

- **Character creation:** Bardo follows your rulebook's character-creation rules. It can roll in the open or check a point buy, and lets you place rolls where the rules allow.
- **Experience and levels:** Bardo adds experience, tells you when a character can advance and applies what the new level gives. The agent writes the rules in its own words; Bardo does not keep rulebook text.

### A modular system

Every campaign has a small core. Add only the modules your game needs, and switch them on or off as the campaign changes. Session Zero describes what each module is for; `bardo setup` and `bardo module` list the available modules.

Modules cover the living world and its calendar, simulation, combat, factions, multiple players, languages, items, money and markets, exploration, the solo oracle, road encounters, downtime and puzzles. Switch a module off without losing its files. Campaigns created before modules keep what they already had and are upgraded automatically; a module added later starts off.

The agent guide stays short. It contains the core instructions for every turn and a list of topics the agent can read with `bardo guide <topic>` when needed. It lists only the modules that are on and keeps your own notes when Bardo writes it again.

### Any game, your rules

- Bardo works with any tabletop RPG. Give it the rules in your own words, or let your agent draft them from your rulebook.
- Rules can define named checks, dice expressions, outcome bands (such as `10+` success and `7–9` cost), ties and opposed rolls.
- A check is rolled only after you approve the exact rule. If the rule changes, it needs approval again.
- When a game has no rule for something, the agent asks you for one, or at least asks which dice to use. If nobody has decided how fights work, it asks before the first fight.
- Rules can define what each outcome does: damage, a condition, ammunition spent or another effect. Bardo rolls and applies those effects in the same step as the check, so they are not forgotten or softened by the agent. You approve the effects with the rule.
- Situational modifiers apply only within the range the rule allows, and their reasons are logged. Conditions can last for a period of world time or a number of combat rounds, then end automatically.

### Fair dice

- Bardo rolls every die, never the agent, and logs who rolled, the reason and every face.
- It supports sums, keeping the highest or lowest dice, counting successes, exploding on the highest face, Fudge dice and rerolling low faces once.
- It adds the roller's stats and reports the outcome band. A rule can make a natural face, such as a 20 on a d20, count as the top or bottom band.
- GM rolls can be made in secret and do not appear in player views.
- Re-rolls are flagged. Undone rolls stay in the log marked `void`, so undo is never a way to fish for a better result.

### Tables and the oracle

- Keep random tables in the campaign for encounters, rumours, loot, weather and anything else your game needs. The agent writes them from your setting or rulebook in its own words.
- Bardo checks that a table covers its dice and can roll by range, weight or a d66. A table entry can roll its own dice or call another table; every die is logged.
- Starter tables for inspiration words, NPC traits, complications and place details are included for you to copy and adapt.
- GM-only tables keep results from the party until the story reveals them.
- **The solo oracle (module):** Ask a yes-or-no question at the odds suggested by the story. The answer can be yes, no or either, sometimes with an "and" or a "but", and occasionally a twist. Asking the same question again is flagged like a re-roll.

### Encounters on the road (module)

- Encounter tables can depend on the terrain, kind of place, region, time of day, season and weather. Bardo picks the table that best fits and rolls it, logging every die.
- Each leg of a journey and every few hours of passing time can trigger a chance check, using the odds set by the table, region or world pack.
- These checks are GM-only. A player view does not reveal whether an encounter check succeeded. A hit does not create an encounter by itself; the agent decides how it enters the story or whether it passes unnoticed.
- Two starter encounter tables are included to copy and adapt.

### Downtime between adventures (module)

A week of training, crafting or rest can be resolved as one step. The clock advances, the activity's check is rolled for each day or week as its rule says, the cost is paid and the results are applied. Several characters can spend the same time together; an NPC's downtime remains GM-only. Undo takes the whole step back.

### Puzzles (module)

Riddles, locks and ciphers keep their solutions from the players. Hints are given in order, and every attempted answer is logged and checked. The player is told only whether the puzzle is solved. The GM can accept an answer that is right in spirit, and solving a puzzle can complete a quest step.

### Secrets and perception

The player sees only what the party knows. Bardo works out what each character perceived when something happens, then builds player views from that. What nobody in the party saw does not reach those views.

- **GM-only text:** Text under a `## GM only` heading in a character, NPC, place or thing file stays out of player views. Use `--gm-text` when adding it, or add the heading by hand.
- **Secret facts:** `--secret key=value` hides a fact, showing `[hidden]` wherever the value appears in player views. Numbers and very short or common values cannot reliably be hidden; Bardo refuses a one-letter value and warns about other values that are too easy to infer. Put those details under `## GM only` instead.
- **Hidden identities:** An NPC added with `--shown-as "a hooded pilgrim"` appears under that description until a character learns the real name.
- **Knowledge by character:** A character knows what they witnessed or were told. Characters can learn from one another or forget what they know, and `bardo scene --as <character>` shows what one character knows.
- **Learning a secret:** When a character discovers a secret, record that knowledge with `bardo learn`. That character's view and the party's view can then show what they learned, while the same information can remain hidden from other characters.
- **Separate views:** Normal `scene`, `history` and `world` output is player-safe. Adding `--gm` shows the GM's full view and must stay with the GM.
- **Warnings:** Bardo warns when a secret slips into normal text. It also keeps GM-only events, clues and scheduled events out of player views.
- **Consistency tests:** Twin-campaign tests compare campaigns that differ only in what the party never saw. Their player-facing views and replies should match, apart from event numbers. Event numbers count every event, so a gap can show that something unseen happened, but not what it was. With world simulation, the effects of GM-only goals reach the party only through the world itself: a rumour where they are, an NPC they meet or a changed market price. They are not revealed out of band through identifiers, roll numbers, counts, refusals or true names.

There are limits to what can be hidden. The campaign files contain the GM's information, and the agent reads those files. Anyone who opens the campaign folder can see it, and an agent that ignores its guide can reveal it. Bardo keeps secrets out of player-facing views; it is not file encryption or a security boundary between people who can access the campaign folder. There is also one shared clock, so the party may notice time passing while an NPC travels out of sight and may infer that a hidden route exists from how long someone took to leave. See [`docs/perception.md`](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/perception.md) for the details.

### A living world

- **World clock and calendar:** Track days, hours, dates and deadlines, with an optional calendar of your own months, weekdays and hours per day.
- **Travel and scheduled events:** Places have exits and travel times. Moving and taking the shortest route advance the clock, with travel modes such as walking or horseback. Planned events happen when their time comes, once or repeatedly, and are witnessed by whoever is there.
- **Time jumps:** Advance days or years in one step with `bardo time advance`. Every scheduled event along the way is processed in order, and one undo reverses the whole jump.
- **Simulation tick (module):** Each day that passes, Bardo runs the world simulation using its rules and dice. Factions pursue goals and set rivals back, NPCs follow personal goals and travel, markets change stock and prices in response to production, demand and the party's trading, exchange rates drift, and rumours travel along the roads from place to place.
- **A chronicle:** Notable world events are written to `rules/world/chronicle.md`. The GM can inspect the daily log, preview future ticks without writing them, or overrule a result with a reason. The same campaign and history produce the same simulation results.
- **Weather and routines:** With the world module, Bardo tracks weather, festivals, market prices and news in places the party has visited. NPCs can have daily routines and be where they should be at any hour.
- **A world for your setting:** World packs define names, terrain, goods, weather, festivals, eras and calendar words. Built-in packs give you a starting point for different genres. An optional generated world can fill in regions, settlements, routes, sites and history, including continents, seas, kingdoms, borders, rulers, faiths and peoples, without replacing what you have already written.
- **World reports:** The GM can inspect regions, settlements, routes, markets, history, weather forecasts and current NPC locations. The world moves along real exits; a narrative jump that breaks the map needs a stated reason.

The world can hold up to 10,000 characters, places and things, with an index to keep commands quick.

### Gear, money and markets

- Backpacks, chests and pouches hold things. A closed container hides its contents from everyone except the person carrying it.
- Character sheets show what a character carries and wears, and the value of their gear where it is known.
- `bardo thing` shows an item's history as the party has seen it: who held it and where it went. Things can change hands with `bardo give`, and stacks of items can be split.
- Facts can change during play. Characters present see the change; everyone else keeps believing what they last saw until they witness it or are told.
- **Items (module):** Track rarity, wear and loot rolled from tables. When a weapon's wear runs out, it breaks.
- **Money (module):** Use the setting's own currencies and coins, keep a purse for each character, pay one another and buy or sell at market prices. Prices follow the season and the news; foreign currency is converted at the current rate. The agent narrates the haggling while Bardo keeps the sums.

### People, factions and clocks

- **NPC profiles:** A person can have a GM-only profile with personality, motive, goal, fear and voice. A player can read their own character's profile.
- **Bonds:** Track how one person feels about another, from hostile to devoted, with a short note. You see a bond change when you witness it; otherwise you learn about it as you learn anything else.
- **Factions (module):** Track guilds, cults, houses, membership, spies, what each faction thinks of the party and what it is working toward. A spy looks like anyone else until discovered.
- **Progress clocks:** Count segments toward a goal, such as a ritual or a rival's plan. Clocks can count down with world time, and GM clocks stay hidden.

### Exploration (module)

- **Hidden ways and places:** Secret doors and undiscovered places stay out of every player view, route and map until a character finds them, usually with a check. Whoever discovers a place can tell the others.
- **Travel that follows the terrain:** Trails are slower than roads, rivers can be faster, and fords or ferries cost time. Rain and storms slow travel. `bardo route` plans a journey using the weather the party can see.
- **Supplies:** Track rations, water or whatever the rules require. Supplies are spent for each day on the road, with a warning when they run low. Your rules decide what happens when the party goes hungry.
- **Maps:** A map shows the places the party knows, the routes it has seen and how long they take. It can be displayed as text or opened as a picture.

### A story with a purpose

- **Quests:** Keep one main quest at a time, plus side, secret and personal quests. Each quest has a goal, stakes, who gave it, ordered steps, clues and an outcome: done, failed or abandoned.
- **Deadlines:** A threat on the world clock happens when its time comes whether or not the party arrives. Closing the quest cancels its deadline.
- **Clear next steps:** Every scene shows the next step for each open quest. `bardo quest list` answers "what are we doing?" without spoilers.
- **Prompts for the agent:** Bardo warns when there is no main quest, a quest has no next step or has stalled, or a deadline is close.
- **Threads and clues:** Threads track open questions, promises and foreshadowing that are not full quests. Clues are tied to what they are evidence of; the party sees a clue when a character finds it, and learns what it points to only when they have the knowledge to understand it.
- **Rumours and beliefs:** NPCs can pass on what they believe, whether true or false. Everyone present hears the rumour the same way; only the GM's view says which beliefs are wrong.

### Fights (combat module)

- Track turn order, rounds, joining and leaving, dice and counters.
- Track sides so Bardo can tell when only one side is left standing. Ending the fight remains the GM's decision.
- Rounds can advance the world clock when your rules say how long a round lasts.
- Choose a defeat rule, such as reaching zero hit points. Bardo removes a combatant from the fight as soon as the rule is met.
- At the end, see the checks rolled and the damage each combatant dealt and took.

### Memory and campaign history

- **Session brief:** At the start of every session, Bardo gives the agent a short brief: the player's limits first, then where everyone is, the fight, the last recap, open quests and threads, and recent events. The agent can use the brief instead of reading the whole campaign every time.
- **Search:** Search people, places, history, knowledge, quests, threads, clues, tables and rules. A player-facing search sees only what the party knows.
- **Sessions and recaps:** Play sessions are numbered, and each ends with a recap written for the player. Bardo refuses a recap that contains a secret, an unknown name or the GM's own words.
- **History:** Keep a full history of what happened, newest last, as the party knows it or as the GM does.
- **Campaign checks:** `bardo check` checks the campaign, adopts hand edits when asked and can repair a log line cut short by a crash.
- **Safe writes:** Changes are all-or-nothing, including when a command is interrupted or two commands run at once.

### CLI and developer workflow

- Every command can return JSON for tools and scripts.
- Bardo finds the campaign when you run a command from any folder inside it. Use `--campaign <folder>` or `BARDO_CAMPAIGN` when working outside the campaign.
- Built-in help, shell completion and clear errors explain how to fix common problems.

### Names that fit the world

`bardo name --gm` suggests names for new characters and NPCs using the peoples in the campaign's world pack. Each people has its own sounds and naming forms by standing, family and place. You can shape suggestions with options such as `--people`, `--at`, `--status`, `--family` and `--parent`. Bardo never suggests a name, or given name, that the campaign already uses. Built-in packs include `default`, `neutral` and `starfaring`, and can be adapted to your setting. Names follow a people's culture, family and standing, not appearance.

## Undo

```sh
bardo undo
```

Undo reverses the latest event, including its file changes, clock, fight, schedule and condition durations. Dice rolls are not deleted; they stay in the log marked `void`, so undo is never a free re-roll. Use `bardo history` to see what happened.

## Files are the truth

A campaign is a folder of Markdown files you can open and read. There is no proprietary database or lock-in.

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
├── sessions/           # Session logs
├── handouts/           # Player handouts (players module)
├── story/              # Session Zero, limits, players, quests, threads and clues
└── .bardo/             # Internal history, dice log and undo images
```

- `bardo.json` stores the campaign format, active modules, name, party and house style.
- `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` give the agent its instructions. Add your own instructions under `## Your notes` at the end of `AGENTS.md`; Bardo keeps them when it rewrites the guide.
- `rules/` holds the rules of play in your own words. `rules/world/` holds the world pack, calendar and generated world.
- `story/` contains Session Zero answers, limits, the players at the table, quests, threads, clues and play-session recaps.
- `.bardo/` contains Bardo's own history, dice log and undo images. Do not edit it by hand.

Put the campaign folder in Git or another backup tool; it is your save game. After editing a file by hand, run `bardo check` to see whether the campaign is still sound. Use `bardo check --accept` to have Bardo adopt your changes.

Keep `.bardo/state.json`. Bardo cannot rebuild a lost copy: its undo images keep only a hash of the game state left by each event. If `state.json` is missing, the campaign refuses every command until the file is restored.

## The Salt Road example campaign

Explore [The Salt Road](https://github.com/bardo-ttrpg/bardo-cli/tree/main/examples/the-salt-road), a fully seeded campaign built with Bardo's own commands. It includes a completed Session Zero, a living world, a market and its currency, a faction with clocks, an NPC profile, a first session log and several days of world simulation. Copy it to explore an existing campaign or use it as a starting point.

## Contributing and security

- **Contributing:** See [CONTRIBUTING.md](https://github.com/bardo-ttrpg/bardo-cli/blob/main/CONTRIBUTING.md).
- **Security:** Report vulnerabilities through [SECURITY.md](https://github.com/bardo-ttrpg/bardo-cli/blob/main/SECURITY.md).
- **Changes:** See [CHANGELOG.md](https://github.com/bardo-ttrpg/bardo-cli/blob/main/CHANGELOG.md).

## Licence

MIT
