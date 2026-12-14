### Added

- `bardo init` with no arguments, at a terminal, asks "What's your campaign called?", makes the folder from the name and says to open it with your agent and ask it to be your Game Master. Without a terminal, and with a folder name or any flag, it works as before.
- `bardo init` writes each agent's project settings so that `bardo` commands, and no other, run without a permission prompt: `.claude/settings.json`, `.codex/rules/bardo.rules` and `.gemini/settings.json`. An existing settings file gets the rule added, or is kept and named in init's output. docs/agents.md says how to remove it.
