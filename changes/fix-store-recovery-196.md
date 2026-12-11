### Fixed

- **Parallel `bardo pause` or `bardo resume` commands record one event.** The log is read under the lock; the others answer "already paused" or "not paused". A command that decides from a log or `state.json` it read before taking the lock is refused `STALE` when either changed, instead of committing on old facts.
- **Parallel `bardo roll --gm` commands (and `oracle`, `table roll`, `encounter roll`) get the `REROLL` warning** when they repeat each other: the warning compares with the log read under the lock.

### Changed

- **Crash recovery is tested when the recovering command is stopped too.** Every pair of commit steps (49) is run: a command stopped at one, the next stopped at another while it replays the journal, a third finishing, then compared with an uninterrupted run (#194).
