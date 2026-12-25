# What Bardo does

Your agent tells the story. Bardo takes care of the rules, the records and the world around it. This page lists everything it does at the table. To install Bardo and start a campaign, see the [README](https://github.com/bardo-ttrpg/bardo-cli#readme).

## Why Bardo?

AI agents are good storytellers. A long game also needs fair dice, rules that don't drift, a memory that lasts and a clear line between what the Game Master knows and what the players know. Bardo takes care of those, so your agent can focus on the story.

- **Fair dice:** Bardo rolls the dice, not your agent. Every roll is written down with who rolled, why and what came up. Re-rolls are flagged, and undone rolls stay in the log marked `void`.
- **Your rules:** Bardo uses the rules you give it. It won't roll a check until you approve the exact rule, and it applies the results itself instead of trusting your agent to remember them.
- **Secrets stay secret:** Each character knows only what they saw or were told. Player views show only what your party knows, never the Game Master's private notes.
- **A living world:** Time passes and events happen on schedule. With the world modules on, factions, characters, weather and markets move on their own while your party is elsewhere.
- **A memory that lasts:** Your campaign is a folder of text files. Read it, edit it, back it up or keep it in Git.
- **Only what you need:** Every campaign starts small. Turn extra parts (modules) on or off as your game needs them.

Bardo is free and open source under the MIT licence, with no account, subscription or AI service of its own. Bardo sends nothing anywhere. Your agent's provider can see what your agent reads, as with anything else you use your agent for.

## Before the game: Session Zero

- **A game built around your table:** Before the first scene, your agent asks how you want to play: the game and its rules, the setting, the modules you need, the tone, your limits, a content rating (violence, sex, horror, language, drugs and cruelty, each off, faded, shown or explicit; your model provider's own policy still applies), the party, how characters are made, how dangerous it gets, whether dice are rolled in the open, the length and goal, how the story is told and the opening scene.
- **One question at a time:** Your agent can add questions of its own. You can answer any of them with "you decide" (`--you-decide` on the command line) and leave it to the Game Master. Answers are saved with `bardo setup answer`. If you name dice for the game, your agent adds `--dice` and Bardo keeps them in `bardo.json`; the tone and narration answers are kept there too.
- **Play waits:** The game starts only when every question is answered and there's a main quest. Until `bardo setup done`, Bardo refuses anything that plays the game: checks and other rolls, records, learning and telling, moving and travel, passing time and scheduling, fights, and changes to counters, facts and things. Bardo tracks this in its own log, so deleting or editing a file doesn't skip it. You can still build the world and make characters during setup: roll dice for a player character (`bardo roll 3d6 --who wren --reason "Character creation: strength"`), set a player character's counter (`=n`), condition or fact (`bardo set`), and give them their starting things (`bardo give`).
- **Your choices, kept:** Answers are saved in `story/session-zero.md` and limits in `story/limits.md`. Your limits show at the top of every scene and every session brief. A campaign made before Session Zero existed counts as already set up; see [`docs/adr/0002`](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/adr/0002-play-waits-for-session-zero.md).

## Safety at the table

- **Lines and veils:** Limits are a list anyone can add to at any time. Lines are things that never appear. Veils are things that happen off-screen. They show in every scene and brief.
- **The X-card:** Anyone can stop play with `bardo pause`. Nothing moves on until the table is ready. You can rewind, skip past the moment or add a limit first, and nobody has to explain why.
- **A safety check:** `bardo check` warns your agent when something it wrote uses a word from one of your lines. It's a safety net, not a guarantee.

## Several players (module)

- Bardo knows which player plays which character. Players' real names stay out of the story.
- **The spotlight:** Bardo counts what each player's characters did in the session and tells your agent who has had the least time in the action, so quieter players get their turn.
- **Handouts:** Send a note, letter or secret to one player only. Only that player's characters learn what it says. Everyone else sees only that a handout was given.

## Languages (module)

- Each people in your world speaks its own language, built from its own sounds and a few hundred common words. Words stay the same from session to session. Ask for a phrase in it, for flavour.
- Bardo tracks who speaks what. If someone speaks a language your characters don't know, they hear that something was said, and in which language if they know of it, but not what it means. Once a character learns the language, they understand it.

## Characters that grow

- **Making characters:** Bardo follows your rulebook's character rules. It can roll in the open or check a point buy (spending a fixed budget of points on stats), and lets you place rolls where the rules allow.
- **Experience and levels:** Bardo adds experience, tells you when a character can level up and applies what the new level gives. Your agent writes the rules in its own words; Bardo doesn't store rulebook text.

## Only the parts you need

Every campaign starts with a small core. Add only the modules your game needs, and switch them on or off as the campaign changes. Session Zero explains what each module is for, and `bardo setup` and `bardo module` list them. Switch one with `bardo module on world` or `bardo module off world`; see [`docs/adr/0004`](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/adr/0004-modules-chosen-in-session-zero.md). Your answer to the modules question in Session Zero switches those modules on and the rest off.

The modules cover: a generated, living world (continents and seas, kingdoms with borders and rulers, faiths and their feasts, peoples who live somewhere, and a dated history, in fantasy, plain or space words), a calendar of your setting's own, a world that moves day by day by itself, fights with turn order, factions, the players at your table, languages, items, money and markets, exploration (hidden paths, travel by road and weather, supplies and the map), the solo oracle, road encounters, downtime and puzzles. Switching a module off keeps its files. Campaigns made before modules existed keep what they had and are upgraded by themselves; a module added later starts switched off.

The guide for your agent stays short. It holds what's needed on every turn and a list of topics your agent can read with `bardo guide <topic>` when the game gets there (`bardo guide --all` prints everything). It lists only the modules that are on, and keeps your own notes when Bardo rewrites it.

## Any game, your rules

- Bardo works with any tabletop RPG. Give it the rules in your own words, or let your agent write them up from your rulebook.
- Rules can set named checks, dice, outcome bands (such as `10+` success and `7–9` with a cost), ties and opposed rolls.
- A check is rolled only after you approve the exact rule. If the rule changes, you approve it again.
- Your agent writes a rule as a draft with `bardo rules put <kind>`, and you approve it with `bardo rules approve <id>`.
- When your game has no rule for something, your agent asks you for one, or at least which dice to use. If nobody has decided how fights work, it asks before the first fight.
- Rules can say what each result does: damage, a condition, ammunition used or something else. For example, a hit takes 1d8 hit points from the target, a miss leaves you off balance for a round, and each shot uses an arrow. Bardo rolls and applies those results together with the check, so they're never forgotten or softened. If a roll is repeated, a second roll is flagged, and undo takes back the whole exchange. You approve the results together with the rule.
- Bonuses for the situation (such as +2 for high ground) apply only within the range the rule allows, and their reasons are logged. Conditions can last for a stretch of world time or a number of fight rounds, then end by themselves.

## Fair dice

- Bardo rolls every die, never your agent, and writes down who rolled, why and every face. If you prefer to roll your own physical dice, say so in session zero: your agent records what each die showed, marked as player-rolled.
- A pool can be sized by a character's stat (`{agi}d6`).
- It handles sums, keeping the highest or lowest dice, counting successes, exploding on the highest face (rolling again), Fudge dice (dice marked plus, minus or blank) and re-rolling low faces once.
- It adds the roller's stats and tells you the outcome band. A rule can make a natural roll, such as a 20 on a d20, count as the best or worst band.
- Game Master rolls can be secret and don't show in player views.
- Re-rolls are flagged. Undone rolls stay in the log marked `void`, so undo is never a way to fish for a better result.

## Tables and the oracle

- Keep random tables in the campaign for encounters, rumours, loot, weather and anything else your game needs. Your agent writes them from your setting or rulebook in its own words.
- Bardo checks that a table covers its dice, and can roll by range, by weight or on a d66 (two dice read as tens and units, 11 to 66). An entry can roll its own dice or call another table (`{1d4} wolves from {table:pack}`); every die is logged.
- Starter tables for inspiration words, character traits, complications and place details are included for you to copy and change.
- Game Master tables keep their results from the party until the story reveals them.
- **The solo oracle (module):** Ask a yes-or-no question at the odds the story suggests. The answer is yes, no or either way, sometimes with an "and" or a "but", and now and then a twist. Asking the same question again is flagged, like a re-roll.

## Encounters on the road (module)

- Encounter tables can depend on the terrain, the kind of place, the region, the time of day, the season and the weather. Bardo picks the table that fits best and rolls it, logging every die.
- Each part of a journey, and every few hours that pass, can bring a chance of an encounter, at the odds the table, region or world pack sets.
- Only the Game Master sees these chances. Player views never show whether one came up. A hit doesn't make an encounter happen by itself: your agent decides how it enters the story, or whether it passes unnoticed.
- Two starter encounter tables are included to copy and change.

## Downtime between adventures (module)

A week of training, crafting or rest can be played out in one step. The clock moves forward, the activity's check is rolled for each day or week as its rule says, the cost is paid and the results are applied. Several characters can spend the same time together; what a non-player character does stays with the Game Master. Undo takes back the whole step.

## Puzzles (module)

Riddles, locks and codes keep their answers from the players. Hints come in order, and every guess is logged and checked (ignoring case, accents, punctuation and a leading "the"). The player is told only whether the puzzle is solved. The Game Master can accept an answer that's right in spirit, and solving a puzzle can complete a quest step.

## Secrets and what each character knows

You see only what your party knows. When something happens, Bardo works out what each character noticed, and builds the player views from that. What nobody in the party saw never reaches them.

- **Game Master notes:** Text under a `## GM only` heading in a character, non-player character, place or thing file stays out of player views. Every character, place and thing has its own file. Use `--gm-text` when you add it, or add the heading by hand.
- **Secret facts:** `--secret key=value` hides a fact and shows `[hidden]` wherever its value would appear in player views. Numbers and very short or common values (such as `14`, `true`, `no` or a single letter) can't reliably be hidden: Bardo refuses a one-letter value and warns about the others (`SECRET_NOT_HIDEABLE`). Put those under `## GM only` instead.
- **Hidden identities:** A character added with `--shown-as "a hooded pilgrim"` appears under that description until someone learns their real name (`bardo learn wren "…" --name hooded-pilgrim`).
- **What each character knows:** A character knows what they saw or were told. Characters can tell each other things or forget them, and `bardo scene --as <character>` shows what one character knows.
- **Learning a secret:** When someone shares a secret, `bardo learn wren "…" --secret hooded-pilgrim:carries` tells Bardo that Wren knows it. From then on, Wren's view and the party's view show it instead of `[hidden]`. If another character keeps the same words secret, they stay hidden, and Bardo warns `SECRET_STILL_HIDDEN`. A secret quest stays out of your view until a character learns of it (`bardo learn … --quest <id>`).
- **Separate views:** The normal `scene`, `history` and `world` are safe for players. Adding `--gm` shows the Game Master's full view, which is for the Game Master only.
- **Warnings:** Bardo warns when a secret slips into normal text, and keeps Game Master events, clues and planned events out of player views.

There are limits to what can be hidden. The campaign files hold the Game Master's information, and your agent reads those files. Anyone who opens the campaign folder can see it, and an agent that ignores its guide can give it away. Bardo keeps secrets out of what it shows players; it doesn't lock files or protect them from people who can open the folder. There's also one shared clock, so the party may notice time passing while someone travels out of sight, and guess at a hidden route from how long they took. [`docs/perception.md`](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/perception.md) has the details, including how this is tested.

## A living world

- **Clock and calendar:** The world clock tracks days, hours, dates and deadlines, with an optional calendar of your own months, weekdays and hours in a day.
- **Travel and planned events:** Places have exits and travel times. Moving and taking the shortest route move the clock forward, on foot, on horseback or however your world travels. Planned events happen when their time comes, once or again and again, and whoever is there sees them.
- **Skipping time:** Jump days or years ahead in one step with `bardo time advance 400d`, or `--until` a date. Every planned event on the way happens in order, and one undo takes back the whole jump.
- **The world moves on its own (module):** Each day that passes, Bardo moves the world forward by its rules and dice. Factions chase their goals and set rivals back, characters follow their own goals and travel, markets change what they sell and for how much as people make, buy and trade, exchange rates drift, and rumours travel the roads one place a day.
- **A chronicle:** Notable world events are written to `rules/world/chronicle.md`. All of it belongs to the Game Master until the party is there or hears about it. When time passes, the reply ends with a short summary. `bardo world log --gm` lists what the world did, day by day. `bardo tick --days 30 --dry-run --gm` (a tick is one day of the world moving) previews the next days without changing anything. `bardo overrule <id> --reason "…"` takes one result back, and logs it. The same campaign and history always give the same world.
- **Weather and routines:** With the world module, Bardo tracks weather, festivals, market prices and news in places the party has been. Characters can have daily routines and be where they should be at any hour.
- **A world that fits your setting:** World packs set the names, terrain, goods, weather, festivals, eras and calendar words. The built-in packs give you a start for different genres: `bardo world pack use default`, `neutral` or `starfaring`. Bardo can also generate a world, with regions, towns, routes, sites and history, including continents, seas, kingdoms, borders, rulers, faiths and peoples, without replacing anything you've already written. A kingdom's ruler or a faith's priest can be made when the story needs one (`bardo world npc`), with a name from the people of their region.
- **World reports:** The Game Master can look at regions, towns, routes, markets, history, weather forecasts and where every character is right now. The world moves along real exits, and a story jump that breaks the map needs a stated reason.

A world can hold up to 10,000 characters, places and things.

## Gear, money and markets

- Player characters, non-player characters, places and things each have their own file. Things can lie somewhere or be carried. Characters have stats, counters (hit points, stress, ammo and so on) that tell you when they hit zero, and conditions.
- Backpacks, chests and pouches hold things. A closed container hides what's inside from everyone but whoever carries it.
- Character sheets show what a character carries and wears, and what their gear is worth where that's known.
- `bardo thing` shows an item's story as the party has seen it: who held it and where it went. Hand things over with `bardo give`, and split stacks of items.
- Characters wear or hold their gear, and stacks show as "3 × Torch". Facts can change during play (`bardo set wren mood=tired`). Characters who are there see the change; everyone else believes what they last saw until they see it or are told.
- **Items (module):** Track rarity, wear and loot rolled from tables. When a weapon wears out, it breaks.
- **Money (module):** Use your setting's own currencies and coins, keep a purse for each character, pay each other, and buy or sell at market prices. Prices follow the season and the news, and foreign money is changed at today's rate. Your agent plays out the haggling while Bardo keeps the sums.

## People, factions and countdowns

- **Character profiles:** A non-player character can have a profile only the Game Master sees, with personality, motive, goal, fear and voice. A player can read their own character's profile.
- **Bonds:** Track how one person feels about another, from hostile to devoted, with a short note. You see a bond change if you witness it; otherwise you learn about it like anything else.
- **Factions (module):** Track guilds, cults, noble houses, who belongs, spies, what each faction thinks of the party and what it's working toward. A spy looks like anyone else until you find them out.
- **Countdowns (`bardo clock`):** These are separate from the world clock. Count segments toward a goal, such as a ritual or a rival's plan. A countdown can run on world time ("the ritual completes in 6 days"), and the Game Master's countdowns stay hidden.

## Exploration (module)

- **Hidden paths and places:** Secret doors and undiscovered places stay out of every player view, route and map until a character finds them, usually with a check. Whoever finds a place can tell the others. A secret place gets a neutral id (`place-1`, `place-2`) unless you give `--shown-as` or `--id`, so the commands you run name nothing.
- **Travel that follows the land:** Trails are slower than roads, rivers can be faster, and fords or ferries take time. Rain and storms slow travel down. `bardo route` plans a journey with the weather the party can see.
- **Supplies:** Track food, water or whatever your rules need. Supplies are used up for each day on the road, with a warning when they run low. Your rules decide what happens when the party goes hungry.
- **Maps:** A map shows the places the party knows, the routes it has seen and how long they take. Show it as text or open it as a picture.

## A story with a purpose

- **Quests:** Keep one main quest at a time, the campaign's purpose, plus side quests, secret quests (hidden until a character learns of them) and personal quests (tied to one character). Each quest has a goal, what's at stake, who gave it, steps in order, clues and an ending: done, failed or abandoned. Manage them with `bardo quest add`, `step`, `clue`, `deadline` and `close`; see [`docs/adr/0003`](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/adr/0003-quests-give-the-story-a-purpose.md).
- **Deadlines:** A threat on the world clock happens when its time comes, whether or not the party gets there. Closing the quest cancels its deadline.
- **Clear next steps:** Every scene shows the next step for each open quest. `bardo quest list` answers "what are we doing?" without spoilers.
- **Nudges for your agent:** Bardo warns your agent when there's no main quest, when a quest has no next step or has stalled, or when a deadline is close.
- **Threads and clues:** Threads keep track of open questions, promises and hints of what's to come that aren't full quests. Your agent closes each one with how it turned out, and threads only the Game Master knows stay hidden. Each clue is tied to what it points to: the party sees a clue when a character finds it, and learns what it means only when they know enough to understand it.
- **Rumours and beliefs:** Characters can pass on what they believe, true or false. Everyone there hears a rumour the same way, and a character can doubt what they were told. Only the Game Master's view says which beliefs are wrong.

## Fights (combat module)

- Track turn order, rounds, who joins and leaves, dice and counters.
- Track sides, so Bardo can tell when only one side is left standing. Ending the fight stays the Game Master's call.
- Rounds can move the world clock forward when your rules say how long a round lasts.
- Choose when someone is out, such as at zero hit points. Bardo takes them out of the fight as soon as that happens.
- At the end, see the checks rolled and the damage each fighter dealt and took.

## Memory and campaign history

- **Session brief:** At the start of every session, Bardo gives your agent a short brief: your limits first, then where everyone is, any fight, the last recap, open quests and threads, and what happened recently. Your agent can read the brief instead of the whole campaign every time.
- **Search:** Search people, places, history, knowledge, quests, threads, clues, tables and rules. A player search finds only what the party knows.
- **Sessions and recaps:** Sessions are numbered, and each ends with a recap written for the players. As a safety net, Bardo refuses a recap that holds a secret, a name the party hasn't learned or the Game Master's own words, even when they're spelled a little differently (other capitals, accents added or dropped, look-alike letters or hidden characters).
- **History:** Keep a full history of what happened, newest last, as the party knows it or as the Game Master does.
- **Campaign checks:** `bardo check` checks the campaign, takes in your hand edits when you ask, and can repair a log line cut short by a crash.
- **Safe saving:** Changes are saved all at once or not at all, even if a command is interrupted or two run at the same time.

## For scripts and developers

- Every command can answer in JSON for tools and scripts.
- Bardo finds the campaign when you run a command from any folder inside it. Use `--campaign <folder>` or `BARDO_CAMPAIGN` when you're outside it.
- Built-in help, shell completion and clear error messages explain how to fix common problems.

## Names that fit the world

`bardo name --gm` suggests names for new characters using the peoples in your world pack (`rules/world/pack.json`). Each people has its own sounds and ways of naming by rank, family and place. Shape the suggestions with options such as `--people`, `--at`, `--status`, `--family` and `--parent`. Bardo never suggests a name, or a first name, the campaign already uses. The built-in packs are `default`, `neutral` and `starfaring`, and you can adapt them to your setting. A place's people is its `people` fact. The suggestions are for the Game Master, since they can include names for characters whose real name is hidden. Names follow a people's culture, family and rank, never looks; see [`docs/adr/0001`](https://github.com/bardo-ttrpg/bardo-cli/blob/main/docs/adr/0001-names-come-from-the-campaigns-peoples.md).

```text
$ bardo name --gm --people hill --status noble --count 3
GM VIEW (spoilers)
Names (hill, noble): Elder Borur of Clan Korum · Thane Dunur of Clan Drora · Thane Dura of Clan Dubaka.
```
