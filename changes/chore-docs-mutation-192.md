### Changed

- **`CONTRIBUTING.md` points to `AGENTS.md` for the layout and the rules instead of repeating them.** `AGENTS.md` now names `plugins/bardo` and every file `pnpm gen:skill` writes, and `docs.test.ts` fails when a folder, a path named in backticks or a skill drifts from the repository.

### Added

- **A mutation-score floor for the files that guard secrecy and durability.** `.github/workflows/mutation.yml` runs Stryker on each of the eight files weekly and by hand (never on pull requests) and fails a job when the file's score falls below its floor in `packages/cli/scripts/mutation-floors.json`.
