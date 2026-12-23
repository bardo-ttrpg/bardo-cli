# packages/cli

`bardo` itself: the commands, the campaign store and the output. The root `AGENTS.md` comes first; this adds what is particular to the CLI.

## How a command runs

1. `src/main.ts` parses the command line with `effect/cli`; `src/commands.ts` lists the commands, which live in `src/commands/`.
2. The command opens the campaign (`open` in `src/commands/shared.ts`, which first finishes a command a crash stopped), reads what it needs from the store and calls core's decider.
3. `store.commit` writes the plan under the campaign's lock: the journal (`.bardo/pending.json`) first, then the undo image, the files, the entity index, `state.json`, `events.jsonl` and `dice.jsonl`, and last it removes the journal. Each step is a `BARDO_TEST_FAULT` point.
4. `run` passes the outcome through `protect` (`src/boundary.ts`), which redacts its data, warnings and errors through the viewer's lens, and prints text or `--json` (`src/output.ts`).

Keep commands thin: load, decide in core, commit. Only `src/output.ts` and `src/main.ts` touch `console`, `process.stdout` or `process.stderr` (Biome's `noConsole` and `test/invariants-output-gate.test.ts` check it).

## Where things are

- `src/store.ts`: `openStore`: wires the parts below and takes the lock; also finds the campaign. `src/storeRead.ts`: reading (cached and size-capped) and the entity index; `src/storeFiles.ts`: containment and the writes; `src/storeCommit.ts`: the commits and the journal; `src/storeRepair.ts`: damaged logs and lock guards; `src/storeBase.ts`: paths, options and file errors. `src/files.ts`: atomic writes, links and containment. A command touches no file itself (Biome fails `node:fs` in `src/commands/`, `init.ts` excepted): it reads a user's file with `readTextFile` (`shared.ts`) and writes a file outside the commit with `store.writeAtomic`. `src/journal.ts`: the journal's format.
- `src/lens.ts`: the lens a view reads through (`viewLens`). `src/boundary.ts`: the last secrecy gate before anything is printed.
- `src/commands/shared.ts`: what every command uses (`open`, `run`, `guarded`, `committed`, the `--as`, `--gm` and `--gm-reply` flags). A helper that several commands need goes there or into core, not into one command's file. A command file imports no other command file: what two commands share lives in a helper module in `src/commands/` (`people.ts`, `worldLines.ts`, `storyFiles.ts`, `supplies.ts`, and the `*Lines.ts` ones such as `clockLines.ts`, `timeLines.ts`, `simLines.ts`, plus `replies.ts`), and `test/invariants-commands-leaf.test.ts` fails on any other import (a command that mounts another's sub-command, `world` with `simulation`'s `worldLogCommand`, is listed there).
- `src/templates/guide.ts`: the campaign guide; `src/templates/skills.ts`: `skills/*/SKILL.md`. Run `pnpm gen:skill` after editing it.
- `package.json` `exports`: `./argv` and `./guide` are what the MCP server bundles; `publishConfig` leaves them out of the npm package (`bardo.mcpb` still lists them; nothing resolves them there).
- `scripts/`: the standalone build, the smoke test, licences, CI's path rules (`ci-paths.ts`), the changelog fold (`changelog.ts`) and the release's version fields and changelog check (`release.ts`).

## Tests

- `test/` is mostly process tests: they run the test build, `dist-test/`, and a run with no build, or one older than the sources, fails naming `pnpm build` (`test/build-fresh.ts`): build, then `pnpm exec vitest run packages/cli/test/<file>`.
- `test/noninterference-*.test.ts` are the secrecy properties: two games that differ only in what is hidden give every player view the same output. They take most of the test time, and CI runs them as jobs of their own.
- Test seams, only in the test build (`dist-test/`, never published) and only with `BARDO_TESTING=1` set: `BARDO_TEST_FAULT=<step>` exits the process after that commit step (`lock-temp`, after a lock file's temp file is written and before it is linked into place; `lock`, `journal`, `undo`, `files`, `index`, `state`, `events`, `dice`, `clear`; `upgrade-<step>` for the same step of a format-1 campaign's upgrade), `BARDO_TEST_FAULT=render` makes a command's text output fail after its commit, `BARDO_LOCK_WAIT_MS=<ms>` sets the 5 s lock wait (shorter, or longer where a test queues many commands), `BARDO_INDEX_SETTLE_MS=<ms>` shortens the 2 s a file must stand unchanged before the entity index trusts its stamp, and `BARDO_LOG_CAP_BYTES=<n>` lowers the 256 MB limit on the event and dice logs.
- `test/helpers.ts` holds the shared helpers; `test/slow.ts` scales timeouts for slow machines.
