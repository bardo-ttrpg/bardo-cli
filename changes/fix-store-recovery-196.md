### Fixed

- **Parallel `bardo pause` or `bardo resume` commands record one event.** The log is read under the lock; the others answer "already paused" or "not paused". A command that decides from a log or `state.json` it read before taking the lock is refused `STALE` when either changed, instead of committing on old facts (#196).
- **Parallel `bardo roll --gm` commands (and `oracle`, `table roll`, `encounter roll`) get the `REROLL` warning** when they repeat each other: the warning compares with the log read under the lock (#216).
- **A stopped command whose file you edited by hand can now be finished.** `RECOVERY_CONFLICT` used to tell you to delete `.bardo/pending.json`, which held the command's event, and `check` then reported lost events and said to restore a backup. Its hint now says to run `bardo check --fix`, which finishes the command and leaves your edit in place. It lists each file whose change from the stopped command your edit kept out (the GM view, `check --gm`, also says what the command would have written), because the file then disagrees with the record (a party view names no file, event number or field there, nor in `RECOVERY_CONFLICT` and the pending-journal error of `check`, which say how many files; `check --gm` names them): make the change again with its command or edit the file, then `check --accept` (#213).
- **No command takes the event or dice log past the 256 MB Bardo reads.** A command that would is refused `TOO_LARGE` before anything is written, with a hint on starting the next chapter in a new campaign folder; `bardo undo` still works, as 1/64 of the limit is kept for it. `bardo check --gm` warns `LOG_NEARLY_FULL` from 80% of the limit (#209).
- **`puzzle attempt` is refused `TOO_LARGE` past 10,000 attempts**, and a downtime bounds each counter its results change for every period, not once, so neither writes what a later read refuses (#209).

### Changed

- **Crash recovery is tested when the recovering command is stopped too.** Every pair of commit steps (49) is run: a command stopped at one, the next stopped at another while it replays the journal, a third finishing, then compared with an uninterrupted run (#194).
