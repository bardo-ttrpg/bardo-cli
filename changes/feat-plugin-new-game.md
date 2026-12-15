### Added

- The Claude Code plugin has a `/bardo:new-game` command: it checks for `bardo`, installs it with the official installer after telling the player what it will run and waiting for a yes, asks the campaign's name, runs `bardo init`, and starts Session Zero.

### Changed

- The `bardo-gm` skill's "no `bardo` command" step tells the player first, then runs the official installer (`install.sh` or `install.ps1`) and points to `/bardo:new-game`, in place of `pnpm add -g`.
