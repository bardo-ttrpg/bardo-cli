### Added

- `bardo guide errors <CODE>` prints one refusal code's line instead of the whole table.
- `bardo guide --without-hard-rules` prints the core without the hard rules. The bardo-gm skill and the MCP server's instructions already hold them and now ask for this form, so the hard rules reach the model once.

### Fixed

- The `commands` topic lost flags on 19 rows (`init` had none): each row now shows every flag of its command, and a test fails when a row and a command differ.

### Changed

- The guide no longer repeats what the CLI's own replies say when they apply: the safety stop's procedure (`bardo pause` prints it), the roll reason, the check approval procedure (`rules add` and the `CHECK_NOT_APPROVED` hint print it), the double `check` then `check --accept`, and the detector detail of re-rolls. The core is 800 bytes smaller (a campaign with no modules: 14,431 bytes), and a test fails if a path loads more than recorded (#205).
