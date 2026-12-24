### Fixed

- `--file` and `--recap-file` read only files in the campaign folder, so an agent or chat app allowed to run `bardo` cannot read the rest of your computer. Put the file in the campaign folder first.
- `bardo play` refuses to start from inside a coding agent.
- On Windows, an agent program in the campaign folder is never run instead of the installed one, and `bardo play` looks for the agent's `.exe`.
