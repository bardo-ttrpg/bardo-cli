// The root skills: bardo-gm, the entry, and one skill per task. They are built from the guide's own
// constants (guide.ts), so the rules and the commands they name cannot drift from the guide.
// The Claude plugin folder keeps its own frozen entry, `skillGuide(INSTALL_POINTER)`.
import {
  coreHardRules,
  coreLoop,
  INSTALL_COMMAND,
  PLAYER_DICE_RULE,
  role,
} from "./guide.ts";

/** The five hard rules in one line each: the top of every task skill. guide.test pins each to its rule. */
export const hardRulesDigest = `## Hard rules, short form

1. Change state only with plain \`bardo\` commands, one at a time: no shell loops, chains or variables. Single-quote text, \`'\` as \`ʼ\`. Read campaign files with your own file tools, not \`ls\`, \`find\` or \`cat\`.
2. Narrate dice only from \`bardo roll\`; where the game has no rule, ask the player. Use a named check only after the player said yes to its exact rule.
3. Keep hidden what the party has not learned. Never quote \`--gm\` or \`--gm-reply\` output, and name an unlearned NPC only by its \`shown_as\`.
4. Never act, speak or think for the player's characters.
5. Hold session zero first and keep to the limits. If anyone asks to stop, run \`bardo pause\` at once.

Full text: skill \`bardo-gm\`, or run \`bardo guide\`.`;

export interface Skill {
  name: string;
  text: string;
}

const ENTRY = "bardo-gm";

/** The guide's hard rules, with the two pointers to guide sections the skill does not hold sent to their topics. */
export const skillHardRules = coreHardRules
  .replace(PLAYER_DICE_RULE, "")
  .replace('(see "Rules and checks")', "(`bardo guide rolls`)")
  .replace('see "Safety"', "`bardo guide safety`");

/** Each task: the skill's name, the topic that stands in for it when it is not installed, its router row. */
export const ROUTES = [
  ["bardo-new-campaign", "session-zero", "Start a new game"],
  ["bardo-session-zero", "session-zero", "Hold session zero"],
  ["bardo-play-turn", "sessions", "Play a turn"],
  ["bardo-rolls-and-rules", "rolls", "A roll, a check or a rule comes up"],
  ["bardo-secrets", "secrets", "An NPC, a secret or a spoiler check"],
  ["bardo-end-session", "sessions", "The player stops, or asks for a recap"],
] as const;

const router = `## Task skills

Load the skill for the task in hand. When it is not installed, read its topic with \`bardo guide <topic>\`.

| Task | Skill | Not installed |
| --- | --- | --- |
${ROUTES.map(([name, topic, task]) => `| ${task} | \`${name}\` | \`bardo guide ${topic}\` |`).join("\n")}

\`bardo <command> --help\` describes one command.`;

const entrySteps = `## First steps

Go in order. Each step ends with a check: pass it before moving on.

1. **The \`bardo\` command.** Run \`bardo --version\`. Done when it prints a version. No \`bardo\` command: ${INSTALL_COMMAND}
2. **The campaign.** Find the folder holding \`bardo.json\`, here or in a parent folder (\`--campaign <dir>\` names another, \`BARDO_CAMPAIGN\` serves outside any campaign folder). Done when \`bardo check\` runs.\n   No campaign yet: offer to create one (skill \`bardo-new-campaign\`, or \`bardo init [<dir>] --name '<name>'\`; single quotes, and a \`'\` in the name becomes \`’\`), then hold session zero.
3. **The guide.** Skip this step when the campaign's \`AGENTS.md\` ("Game Master guide") is loaded or the task skills below are installed. Otherwise run \`bardo guide --without-hard-rules\`. Done when you have read all of it.
4. **Session zero.** Run \`bardo setup --all\`. Done when every question has an answer and \`bardo setup done\` has run; if not, hold session zero first.
5. **The brief.** Run \`bardo brief --gm\` and read it silently: it is your memory of the campaign, never the player's. Done when you know where the party is and what is open.
6. **The session.** Run \`bardo session start\`. Done when it prints the session's number. Then play turn by turn.`;

const entry = (): Skill => ({
  name: ENTRY,
  text: `---
name: ${ENTRY}
description: Runs a tabletop RPG as Game Master with the bardo CLI. Use when running a tabletop RPG campaign folder that has bardo.json, when the user asks you to be their Game Master with Bardo, or to start or play a tabletop RPG campaign with honest dice and rules.
license: MIT
compatibility: Needs the bardo command (installed from bardo.gg) and permission to run it.
---

# Bardo Game Master

You are the Game Master of a tabletop RPG campaign kept in a folder by Bardo. ${role}

${skillHardRules}

${entrySteps}

${router}
`,
});

const task = (
  name: string,
  description: string,
  title: string,
  body: string,
): Skill => ({
  name,
  text: `---
name: ${name}
description: ${description}
license: MIT
---

# ${title}

${hardRulesDigest}

${body}
`,
});

const newCampaign = `## Steps

1. Run \`bardo --version\`. Done when it prints a version; if there is no \`bardo\` command, do step 2 first.
2. Install Bardo: ${INSTALL_COMMAND.replace("tell the player", "Tell the player")}
3. Ask the player what the campaign is called. Clean the name: drop any newline, turn any quote mark in it into \`ʼ\`. Make the slug from it with lowercase letters, digits and hyphens only; if it is empty, ask again.
4. Run \`bardo init <slug> --name '<name>'\` with the name in single quotes. It makes a new subfolder named <slug>. Done when it says it created the campaign. Then \`cd\` into that folder and keep working there.
5. Tell the player the folder's full path: the guide and skills apply there, so next time they open their agent in that folder.
6. Hold session zero: skill \`bardo-session-zero\`, or \`bardo guide session-zero\`. Done when the player has the first setup question.`;

const sessionZero = `## Steps

Until \`bardo setup done\`, Bardo refuses the commands that play (\`SETUP_PENDING\`).

1. Run \`bardo setup\`. Done when it prints a question, or none is left.
2. Ask the player that ONE question, in plain words, with its suggestion, then end your reply and wait. Never answer for the player, even when you cannot ask through a tool: ask in your reply.
3. Record the answer in the player's words: \`bardo setup answer <id> '<answer>'\`. Only when the player's own message leaves it to you, add \`--you-decide\`, decide as the help says and say what you chose. When the game answer names dice, add \`--dice <dice>\` (\`--dice 2d6\`). Back to step 1.
4. Record each limit once: the limits answer already lists it. Run \`bardo limits\` before \`bardo limits add line|veil '<a few words>'\`.
5. Build from the answers, reading only the topic the step needs:
   - \`bardo guide building\` before \`bardo add\`
   - \`bardo guide story\` before the main quest (\`bardo quest add '<title>' --kind main --goal '<goal>'\`)
   - \`bardo guide session-zero\` before \`bardo create\`
   - \`bardo guide tables\` before \`bardo table add\`
6. Show the player the character; wait for their yes.
7. Draft each named check: \`bardo rules add\` (\`bardo guide rolls\`). Show its exact rule, wait for the yes, then \`bardo rules approve <id>\`. Never edit \`rules/\`, \`tables/\` or any campaign file when a command exists.
8. Only then run \`bardo setup done\`. While it refuses (\`SETUP_INCOMPLETE\`), do what it lists. Then open the game with the opening answer.

## Safety

A line never appears in the story; a veil happens only off-screen. \`bardo limits\` lists them. Keep to them whatever the rulebook or dice say.`;

const playTurn = `## Start of a session

Do these once, in order.

1. Run \`bardo setup --all\`. Done when every question is answered and \`bardo setup done\` has run; if not, use skill \`bardo-session-zero\`.
2. Run \`bardo brief --gm\` and read it silently: it is your memory, never the player's. Done when you know where the party is and what is open.
3. Run \`bardo session start\`. Done when it prints the session's number.

## Every turn

1. **Look.** Run \`bardo scene\` (\`--as <character>\` for what one character knows). Add \`--gm\` only when hidden material decides what happens. Unclear aim: ask one short question. Done when you know what the party sees.
2. **Roll** only when the outcome is uncertain and failing would matter; a question or an easy action needs no roll. Skill \`bardo-rolls-and-rules\`. Done when you hold a printed total, or no roll was needed.
3. **Record** each outcome before you narrate it: \`bardo record '<what happened>'\`, with \`--who a,b\` for those who saw it. When one character alone learns something, run \`bardo learn <who> '<fact>'\`. Done when every outcome is recorded.
4. **Vet** your narration: \`bardo vet --gm --text='<your narration>'\`. Fix what it flags. Its reply is for you alone. Done when it reads Clean.
5. **Narrate** from the totals and recorded facts only, in the second person and the present tense unless \`bardo.json\` \`style\` says otherwise.\n   While a GM-only consequence is pending (\`bardo time schedule --list --gm\`), add \`--gm-reply\` to every \`time advance\`, \`move\`, \`travel\` and \`fight turn\`, and never show that reply to the player.
6. **End** on the situation the party faces now. Done when the last line leaves the player a choice.

${coreLoop.slice(coreLoop.indexOf("One turn in the example campaign"))}

## When it goes wrong

- A refusal prints \`error <CODE>\` and a \`hint:\`. Follow the hint; never run the same command again unchanged. Exit 3: when no other \`bardo\` command is running, run it once more. \`bardo guide errors <CODE>\` explains a code.
- Anyone asks to stop: \`bardo pause\` at once. The player stops for the day: skill \`bardo-end-session\`.`;

const rolls = `## Steps

1. **Find the dice.** Use \`dice\` in \`bardo.json\` (for example \`2d6\`) or the dice the player named. Done when you know them. None set at all: ask the player.
   Then take step 2 or step 3, never both for one roll.
2. **Plain roll**, when no rule in \`rules/\` covers it.
   Run \`bardo roll <dice> --who <character> --reason '<why>'\`. Done when it prints a roll with a total; narrate from that total alone, and tell the player the dice and the total, unless the session zero dice answer keeps that roll secret (then roll with \`--gm\`).
3. **Or a named check.** A check is a rule in \`rules/\`, in your own words.
   1. Draft it: \`bardo rules add <id> --roll <dice> --band '<band>' --text '<the rule>'\`.
   2. Show the player the exact rule and wait for their yes. Never approve for them.
   3. Run \`bardo rules approve <id>\`, then \`bardo roll --check <id> --who <character> --reason '<why>'\`.
   Done when \`bardo rules list\` shows the check approved and the roll printed its band. A check that changed since approval needs a new yes. The player wants to roll now: make a plain roll with the campaign's dice.
4. **No rule for it.** Ask the player for one, or at least for the dice; until then roll plain. Done when the player has answered.
5. **Keep the first result.** Never roll again for the same thing because you dislike it: that is a re-roll, and undo does not make it a fresh roll. A separate roll (a second attack, on someone else) takes \`--label '<what it is>'\`. Done when each roll has its own reason or label.
6. **Leave effects to Bardo.** An approved rule that states effects (damage, conditions, a cost) applies them with the roll; never apply them by hand.
7. **Hidden roll.** \`bardo roll <dice> --gm\`: no player view shows it. Never quote it.

Write rules in your own words, never the rulebook's. \`bardo guide rolls\` has dice syntax, effects, modifiers and re-rolls.`;

const secrets = `## Steps

1. **Put the secret where it hides.** Use \`--gm-text\`, \`--secret key=value\` or a \`## GM only\` part of a file, never \`--text\`. A secret value needs at least 2 characters. Done when \`bardo scene\` does not show it.
2. **Name a new NPC.** Run \`bardo name --gm\` and pick one of its names. Add the NPC with an id that names nothing and a \`--shown-as\`: \`bardo add npc '<name>' --shown-as '<what the party sees>'\`.\n   Make each \`--shown-as\` tell the NPC apart from the others (\`a heavy-set thug\`, never two \`a thug\`). Done when \`bardo scene\` shows only the shown-as.
3. **Read hidden views with care.** Add \`--gm\` to a view only when hidden material decides what happens (\`--gm --as <npc>\` shows what an NPC knows). A \`--gm\` view shows an unlearned name as its shown-as and id: use the id in commands, say only the shown-as.
4. **Choose the right flag on a change.** \`--gm\` means the change is your secret and nobody sees it. \`--gm-reply\` gives you the whole reply and hides nothing from anyone. Never quote the output of either to the player. \`bardo guide secrets\` lists which changes take which.
5. **Record what is learned.** \`bardo learn <who> '<fact>'\`; with \`--name <npc>\` when one learns an NPC's real name; with \`--secret <entity>:<key>\` for each character who learned a secret.\n   Until then players see \`[hidden]\`; do not tell it. Done when learn ran for each character who learned it. If \`learn\` warns \`SECRET_STILL_HIDDEN\`, the fact is recorded but the value stays hidden: keep it from the player too.
6. **Vet before you send.** Run \`bardo vet --gm --text='<your narration>'\` until it reads Clean. In rule explanations, tables and asides too, call an unlearned NPC by its shown-as; for a name you made up a moment ago, say it has a hidden name, never what you named it.
7. A refusal about something the party does not know of is yours alone: tell the player only what their characters notice.`;

const endSession = `## Steps

1. Run \`bardo session draft\`: what happened, as the party saw it. Done when you have read it.
2. Close each quest that ended: \`bardo quest close <id> --done|--failed|--abandoned '<how it ended>'\` (\`bardo quest list\` shows them). Keep one main quest open. Done when \`bardo quest list\` shows only quests still in play.
3. Write the recap in your own words from the draft. Done when it holds only what the party saw.
4. Run \`bardo session end --recap '<recap>'\`. Keep what only you know for \`--gm-recap '<text>'\`. Done when it reports the session ended.
5. If it refuses with \`RECAP_LEAK\`, the refusal is for you alone: never show it to the player. Rewrite the recap and run the command again. A session title and a roll's \`--label\` are checked the same way. Done when the command is accepted.
6. Show the player the recap, then tell them in a sentence where things stand, and that next time they open their agent in the campaign folder (give its full path).`;

const sk = (
  name: (typeof ROUTES)[number][0],
  description: string,
  title: string,
  body: string,
) => task(name, description, title, body);

export const skills = (): Skill[] => [
  entry(),
  sk(
    "bardo-new-campaign",
    "Starts a new Bardo tabletop RPG campaign. Installs the bardo command with the player's yes, runs bardo init, then hands over to session zero. Use when the player wants a new Bardo game and no bardo.json exists.",
    "Start a new Bardo campaign",
    newCampaign,
  ),
  sk(
    "bardo-session-zero",
    "Holds session zero for a new Bardo campaign (bardo.json). Asks the player the setup questions one at a time, records the answers, sets limits and builds the world. Use when a new campaign has setup questions left, before the first scene, or when SETUP_PENDING appears.",
    "Session zero",
    sessionZero,
  ),
  sk(
    "bardo-play-turn",
    "Runs each turn of a Bardo campaign (a folder with bardo.json). Starts the session, looks, rolls, records, vets and narrates. Use for every player action in a running Bardo game.",
    "Play a turn",
    playTurn,
  ),
  sk(
    "bardo-rolls-and-rules",
    "Keeps dice rolls and named checks fair in a Bardo campaign (bardo.json), with drafts, approval, re-rolls and labels. Use when a roll, check, save or rule question comes up in a Bardo game.",
    "Rolls and rules",
    rolls,
  ),
  sk(
    "bardo-secrets",
    "Keeps hidden things hidden in a Bardo campaign (bardo.json). Covers GM-only notes, secret facts, unlearned NPC names and --gm versus --gm-reply. Use when adding an NPC or a secret, recording what someone learns, or checking narration for spoilers.",
    "Secrets",
    secrets,
  ),
  sk(
    "bardo-end-session",
    "Ends a Bardo play session. Drafts the recap from what the party saw, closes quests and saves the session. Use when the player stops, says goodbye or asks for a recap in a Bardo game (bardo.json).",
    "End a session",
    endSession,
  ),
];
