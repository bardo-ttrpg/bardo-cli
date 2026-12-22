### Fixed

- A re-roll reason or an item table entry with a very long run of blanks no longer takes seconds to read.
- Names and text holding `--!>`, which HTML also reads as the end of a comment, are refused like `-->`. A campaign file that already holds `--!>` is reported as damaged; edit that line by hand.
