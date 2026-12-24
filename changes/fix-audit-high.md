### Fixed

- `--file` and `--recap-file` read only files in the campaign folder, so an agent or chat app allowed to run `bardo` cannot read the rest of your computer. Put the file in the campaign folder first.
- `bardo play` refuses to start from inside a coding agent.
- On Windows, `bardo play` runs the agent's `.exe` from a full folder of PATH, so one that only lies in the campaign folder is no longer run.
