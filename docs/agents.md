# Bardo and your agent

This page covers how Bardo works with your agent, which agents it works with, how to add the `bardo-gm` skill, how to play through `bardo play`, how to use Bardo in a chat app, and one safety rule for shared campaigns. To install Bardo first, see [Install Bardo](install.md).

## Using Bardo with your agent

Bardo works inside the coding agent you already use. It writes a Game Master guide into each campaign, so your agent knows to use `bardo` for rolls, moves, facts, records and secrets. The guide follows the instruction-file rules each agent documents.

Open your agent in the campaign folder and ask it to run the game. Most agents read `AGENTS.md`. Claude Code and Gemini CLI also read `CLAUDE.md` and `GEMINI.md`, which Bardo makes as pointers to the main guide. If your agent uses another file, point it to `AGENTS.md` the way its documentation describes. Your agent needs your permission to run `bardo` commands. An agent that reads more than one of these files (Crush, GitHub Copilot CLI and Antigravity can) loads the same guide more than once. That uses a little more of its memory and changes nothing else.

The guide holds what your agent needs on every turn: look at the scene, understand what you want, roll if the rules call for it, record what happened, tell the story from the results and end on what the party faces next. It tells your agent to use `bardo` for every roll, move and fact, and never to reveal secrets. Your agent reads the rest one topic at a time with `bardo guide <topic>` (for example `bardo guide rolls` or `bardo guide combat`). `bardo guide --all` prints all of it.

## Agents

Bardo works with coding agents that can run commands and read an instruction file or agent skill. The [Bardo website](https://bardo.gg/) shows these:

**Terminal and coding agents:** OpenCode, Claude Code, Codex, Grok Build, GitHub Copilot CLI, Gemini CLI, Antigravity CLI, Devin, Mistral Vibe, Kimi Code, Rovo Dev, Pi and Hermes Agent.

**Editors and developer tools:** Cursor, Cline, Windsurf, Roo Code, Kilo Code, Amp, Kiro, Warp, Zed, Replit, Trae, Droid, Augment, Goose, OpenHands, Crush and Continue.

That's not the full list. Any agent that can run commands and follow `AGENTS.md` or agent skills can work with Bardo.

## Add the `bardo-gm` skill

Install Bardo first. The `bardo` command and the `bardo-gm` skill are two separate things: the command runs the campaign, and the skill teaches your agent how to use it. The skills are in this repository, in [`skills`](https://github.com/bardo-ttrpg/bardo-cli/tree/main/skills). `bardo-gm` is the entry: it holds the hard rules, the order to start in and a table that sends your agent to a task skill (`bardo-new-campaign`, `bardo-session-zero`, `bardo-play-turn`, `bardo-rolls-and-rules`, `bardo-secrets`, `bardo-end-session`), and it works alone, falling back to `bardo guide` when the task skills are not installed. Each task skill is short and opens with the hard rules in a few lines. The Claude Code plugin holds `bardo-gm` and `/bardo:new-game` for now.

For Claude Code, `/plugin install bardo --marketplace bardo-ttrpg/bardo-cli` needs Claude Code 2.1.275 or later. On earlier versions, run `/plugin marketplace add bardo-ttrpg/bardo-cli`, then `/plugin install bardo@bardo-ttrpg`.

The README shows the agents that install through a plugin marketplace. Other agents can use the `skills` command: it supports Cursor, OpenCode, Gemini CLI, Antigravity, Amp, Goose, Cline, Windsurf, Kiro, Warp and many more.

```sh
npx skills add bardo-ttrpg/bardo-cli --skill 'bardo-*'
```

`--skill bardo-gm` installs the entry skill alone.

Gemini CLI and Antigravity CLI can also install the skill straight from the repository:

| Agent               | Add the `bardo-gm` skill                                             |
| ------------------- | -------------------------------------------------------------------- |
| **Gemini CLI**      | `gemini extensions install https://github.com/bardo-ttrpg/bardo-cli` |
| **Antigravity CLI** | `agy plugin install https://github.com/bardo-ttrpg/bardo-cli`        |

You can also copy the `skills/bardo-gm` folder (and the other `skills/bardo-*` folders) into your agent's skills folder. For Claude Code, that's `~/.claude/skills/`. The skill can then offer to run `bardo init` when you start in a folder with no campaign yet.

## Play through `bardo play`

Chatting with your agent directly works as described above, and keeps working. `bardo play` is an extra way to play. On Windows, an agent installed only as a `.cmd` shim (as npm installs many) is not supported by `bardo play`: it runs only an `.exe` found on your `PATH`. A small model can forget to check its narration, so a hidden name or a secret can reach you. With `bardo play`, you type into Bardo instead of the agent's own chat. Run it yourself in a terminal: it refuses to start from inside a coding agent. Bardo hands each line to your agent, one turn at a time, and checks the agent's reply the way `bardo vet` does before it prints anything.

```sh
cd my-campaign
bardo play --agent claude
```

- **Agents.** `--agent opencode`, `--agent claude` (Claude Code) or `--agent codex`. Without `--agent`, Bardo uses the one of the three that is installed and says which; if more than one is installed it lists them and asks you to choose, and if none is it tells you to install one. Each runs through its non-interactive mode and keeps one session for the whole game. `--model <name>` is passed to the agent as it is. The agent must be installed and on your `PATH`.
- **A flagged reply never reaches you.** Bardo reads the agent's whole reply first, then checks it. If it names a hidden NPC, states a secret you have not learned or repeats GM-only text, Bardo sends it back with a fixed request to rewrite it. The request names the kind of problem and never the hidden words. The rewrite is checked again.
- **A limit.** After 3 rewrites that are still flagged, Bardo prints a short notice instead of the reply, and the game goes on with your next line. `--max-rewrites <n>` changes the number.
- **When the agent fails.** If the agent is missing, stops with an error, or takes longer than `--timeout` seconds (1200 by default), Bardo says so on stderr and waits for your next line. It never prints what the agent wrote in that case. Press Ctrl-C (or send SIGTERM or SIGHUP) or end the input (Ctrl-D) to stop; the agent is stopped with it.
- **What the agent may read and write.** The agent runs in the campaign folder with your own login. It can read everything in that folder, hidden state included, because it is the Game Master; Bardo, not the agent, keeps that from you.
  - Claude Code loads only your own settings, not the campaign's: the campaign's `.claude/` settings, permission rules and skills, and its `CLAUDE.md`, are left out. Bardo reads the campaign's `AGENTS.md`, the guide, checks it, writes exactly what it read to a private temporary file (a new folder only you can open, with a file only you can read, never the campaign's own path) and points Claude Code at that file with `--append-system-prompt-file`. The folder is removed when the session ends, on Ctrl-C and on an error. `AGENTS.md` must be a regular file inside the campaign folder (not a link) and under 24 KiB, and readable (any error reading it counts as a refusal), or `bardo play` refuses to start Claude Code at all. With no `AGENTS.md`, nothing is appended and play still runs. Hooks and skill shell commands are off, MCP servers are not loaded, and instruction files in folders above the campaign are excluded. The agent is allowed `bardo` commands, the `bardo-gm` skill if you installed it, and reading and editing files under the campaign folder only (`Read(./**)` and `Edit(./**)`, which also cover search and new files; Claude Code decides what a link inside the folder leads to). Your own user settings and plugins still apply.
  - Codex runs with its workspace-write sandbox: it can write only in the campaign folder (and temporary files), but Codex has no setting to limit what it reads. Bardo adds no other hardening for it.
  - OpenCode keeps your own permissions and the campaign's `opencode.json`. Bardo only turns off its loading of your Claude Code instructions. OpenCode's command line has no way to limit reads, writes or the campaign's own config.
  - So open a campaign someone else made only if you trust it, as said below.
- **What it does not do.** It checks the reply's text for the names, secrets and GM-only sentences Bardo knows about, as `bardo vet` does; a hidden thing described in other words passes. It shows the agent's final message of each turn, not its tool output.

## Play in a chat app (MCP)

Bardo also comes as an MCP server, `@bardo-ttrpg/mcp`: a small add-on that lets chat apps use Bardo, with no terminal. In Claude Desktop, download [`bardo.mcpb`](https://github.com/bardo-ttrpg/bardo-cli/releases/latest/download/bardo.mcpb) and open it. Claude Desktop runs it with its own Node.js. Other apps, including Cursor, VS Code, Windsurf, Goose and LM Studio, can add it in their MCP settings. See [`packages/mcp`](https://github.com/bardo-ttrpg/bardo-cli/tree/main/packages/mcp) for how.

You don't need the MCP server to use the `bardo` command.

## Commands Bardo lets your agent run

So that your agent does not ask "Allow bardo roll?" every turn, `bardo init` writes one rule into each agent's project settings: run commands that start with `bardo`, and nothing else. No other program is allowed. `bardo` commands do change campaign files (its own `undo` and `remove` among them), which is the point of the game, so the rule gives the agent that and no more.

| Agent       | File                    | What it holds                               |
| ----------- | ----------------------- | ------------------------------------------- |
| Claude Code | `.claude/settings.json` | `permissions.allow`: `Bash(bardo *)`        |
| Gemini CLI  | `.gemini/settings.json` | `tools.allowed`: `run_shell_command(bardo)` |

Bardo writes nothing for Codex or OpenCode. OpenCode asks for no shell command by default. Codex's default sandbox already runs commands inside the campaign folder without asking; if Codex asks anyway (in read-only mode, say), approve `bardo` for the session. A Codex rule that allows a command runs it outside the sandbox, which Bardo does not ask for.

If one of these files is already in the folder, Bardo adds its rule to the JSON files and keeps everything else, and leaves a file alone, with its reason in init's output, when it is not plain JSON that a rule can be added to (a comment in it, say, or `permissions` that is not an object), when it links outside the campaign folder, is not a regular file, is too large (over 16 MB), or cannot be read or written. A file that already holds the bardo rule is left as it is. To take the permission away, delete the file, or the `bardo` line in it. `bardo init --here` in a folder that already holds files, such as a code project, writes the same two files there, so they can be committed with it; delete them to remove the rule. Claude Code applies the rule only after you trust the folder, and Gemini CLI ignores a folder's `.gemini/settings.json` while the folder is untrusted (its docs, "Workspace settings are ignored", in `docs/cli/trusted-folders.md`; checked at commit 1ae374fd, and an untrusted folder also disables tool auto-acceptance). Both agents check each part of a chained command (`&&`, `;`, `|`) separately, so `bardo roll && rm x` still asks about `rm`, and `bardofoo` does not match. Gemini CLI also asks again for a redirection (`>`) or a `$(...)`.

Settings are the agent's own, and a shared campaign can hold a broader list than Bardo writes: read the next section.

## Only open campaigns you trust

**A campaign from someone else can change how your agent behaves.** Your agent, not Bardo, loads its own files from the folder you open it in: instructions (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`), settings that can run commands (`.claude/settings.json`), MCP servers (`.mcp.json`) and other agent settings (`.codex/`, `.gemini/`, `opencode.json`). Bardo writes its own `AGENTS.md`, `CLAUDE.md` and `GEMINI.md`, but a shared campaign can hold anything. Only open a shared campaign from someone you trust, or check those files first.
