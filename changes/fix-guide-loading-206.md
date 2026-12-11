### Added

- `bardo guide errors <CODE>` prints one refusal code's line instead of the whole table.
- `bardo guide --without-hard-rules` prints the core without the hard rules. The bardo-gm skill and the MCP server's instructions already hold them and now ask for this form, so the hard rules reach the model once.

### Fixed

- The `commands` topic lost flags on 19 rows (`init` had none): each row now shows every flag of its command, and a test fails when a row and a command differ.
