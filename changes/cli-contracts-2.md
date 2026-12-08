### Changed

- **`bardo check --json` has one shape, and `ok` says what the exit code says.** check always answers with its report (`command`, `revision`, `data` with the errors, warnings and counts, and `warnings`). When the report holds an error, `ok` is false and an `error` is added: `CHECK_FAILED`, or `PENDING_RECOVERY` for a command that stopped part-way, with exit 2. It used to say `ok: true` beside its errors, leave out `revision` and `warnings` for a stopped command, and stop with `BAD_FILE`, exit 4 and no report, at a file linked out of the campaign, which is now one of the report's errors. In text, the error line follows the report.

### Fixed

- **`bardo init --here` after a stopped init says it finished the campaign.** It finished it but answered `CAMPAIGN_EXISTS`, exit 2. Without `--here`, that folder is refused with its own code, `INIT_STOPPED` (exit 2; it was `USAGE`). Inits run together on one folder now take turns: one makes the campaign and the others find it made (`CAMPAIGN_EXISTS`), where they were told it had stopped part-way, or got `STALE`.
- **More refusals name the real cause.** Text that must be one line now says what is wrong with it (a tab, a line break, an HTML comment marker, its length), where `record`, `init --name`, `--reason` and the rest said only "must be one line of up to N characters". A character file with a bad value is reported once, as that file's `BAD_FILE`, without `BAD_PARTY` ("Party member 2 is not a character") and `UNKNOWN_HOLDER` for what names it.
- **`check` says which commands finish a stopped one.** It said "the next command that changes the campaign"; every command does, reads such as `bardo history` too, except `bardo check` without `--accept` or `--fix`.
- **`bardo init` warns when it makes a campaign inside another** (`NESTED_CAMPAIGN`), as in another campaign's `characters/` folder.
