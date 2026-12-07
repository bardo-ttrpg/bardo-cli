### Added

- **`pnpm coverage:all`: coverage that counts the bardo processes the tests start.** The process tests run the CLI in child processes, which `pnpm coverage` does not see; `coverage:all` merges their V8 coverage with the in-process tests', maps the test bundle back to `packages/*/src`, and builds that bundle whole for the run so code no test reaches reads as not run. It takes about 30 minutes and a few GB of temporary files; the report is in `coverage/all/`.
