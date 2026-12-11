### Fixed

- **Parallel `bardo pause` or `bardo resume` commands record one event.** The log is read under the lock; the others answer "already paused" or "not paused". A command that decides from a log or `state.json` it read before taking the lock is refused `STALE` when either changed, instead of committing on old facts.
- **Parallel `bardo roll --gm` commands (and `oracle`, `table roll`, `encounter roll`) get the `REROLL` warning** when they repeat each other: the warning compares with the log read under the lock.

### Changed

- **Crash recovery is tested when the recovering command is stopped too.** Every pair of commit steps (49) is run: a command stopped at one, the next stopped at another while it replays the journal, a third finishing, then compared with an uninterrupted run (#194).

### Fixed

- **A stopped command whose file you edited by hand can now be finished.** `RECOVERY_CONFLICT` used to tell you to delete `.bardo/pending.json`, which held the command's event, and `check` then reported lost events and said to restore a backup. Its hint now says to run `bardo check --fix`, which finishes the command and leaves your edit in place; `check` reports the edit and `check --accept` adopts it (#213).
