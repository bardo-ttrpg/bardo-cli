### Fixed

- `bardo handout --file` and `bardo session end --recap-file` refuse a pipe, a device or a folder at once, and a file over 1 MiB, instead of hanging or reading it whole.
- `bardo map --svg` writes the picture through the same contained, atomic writer the store uses, so a crash leaves no half-written SVG.

### Changed

- `pnpm audit` is clean again: the `minimatch` override moves to 11.0.11 and `glob` (c8's `test-exclude`) is pinned to 14.0.8. A weekly workflow, `audit.yml`, runs `pnpm audit` and fails on a new advisory.
