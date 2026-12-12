### Added

- **`pnpm release <x.y.z>` prepares a release.** It sets the version in all eight places, folds `changes/` into the CHANGELOG, and cuts the version's section with its date and links. Publish runs `pnpm release --check` and refuses a tag whose version the CHANGELOG does not release, or when `changes/` still holds a note.

### Changed

- **Publish no longer runs the whole test suite.** It waits for `ci-ok` to pass on the tagged commit, builds and plays the program, then publishes; the suite no longer has to fit in one 30-minute job.
- **A new GitHub release becomes the latest only when it is complete.** It is created as not latest, and marked latest once the CLI is on npm and `bardo.mcpb`, the five standalone archives and `SHA256SUMS` are attached. A failed publish or build leaves the previous release as the latest.
