### Changed

- **A test run that needs a build now fails when the build is missing or older than the sources.** The process tests (the CLI's, the MCP server's and the playtest harness's) run the built bins. A run with no build used to skip thirteen CLI test files and report success, and a run after an edit without `pnpm build` tested the old code. Now such a run fails before any test and says to run `pnpm build`. Test files that need no build (core's) are not affected.
