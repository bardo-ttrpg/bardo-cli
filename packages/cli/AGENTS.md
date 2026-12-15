# packages/cli

`bardo` itself: the commands, the campaign store and the output. The root `AGENTS.md` comes first; this adds what is particular to the CLI.

## How a command runs

1. `src/main.ts` parses the command line with `effect/cli`; `src/commands.ts` lists the commands, which live in `src/commands/`.
2. The command opens the campaign (`open` in `src/commands/shared.ts`, which first finishes a command a crash stopped), reads what it needs from the store and calls core's decider.
3. `store.commit` writes the plan under the campaign's lock: the journal (`.bardo/pending.json`) first, then the undo image, the files, the entity index, `state.json`, `events.jsonl` and `dice.jsonl`, and last it removes the journal. Each step is a `BARDO_TEST_FAULT` point.
4. `run` passes the outcome through `protect` (`src/boundary.ts`), which redacts its data, warnings and errors through the viewer's lens, and prints text or `--json` (`src/output.ts`).

## Where things are

- `src/store.ts`: `openStore`: reading (cached and size-capped), the entity index, the lock, recovering the journal, repairing the log, and the commits. `src/files.ts`: atomic writes, links and containment. A command touches no file itself (Biome fails `node:fs` in `src/commands/`, `init.ts` excepted): it reads a user's file with `readTextFile` (`shared.ts`) and writes a file outside the commit with `store.writeAtomic`. `src/journal.ts`: the journal's format.
- `src/lens.ts`: the lens a view reads through (`viewLens`). `src/boundary.ts`: the last secrecy gate before anything is printed.
- `src/commands/shared.ts`: what every command uses (`open`, `run`, `guarded`, `committed`, the `--as`, `--gm` and `--gm-reply` flags). A helper that several commands need goes there or into core, not into one command's file. A command file imports no other command file: what two commands share lives in a helper module in `src/commands/` (`people.ts`, `worldLines.ts`, `storyFiles.ts`, `supplies.ts`, and the `*Lines.ts` ones such as `clockLines.ts`, `timeLines.ts`, `simLines.ts`, plus `replies.ts`), and `test/invariants-commands-leaf.test.ts` fails on any other import (a command that mounts another's sub-command, `world` with `simulation`'s `worldLogCommand`, is listed there).
- `src/templates/guide.ts`: the campaign guide; `src/templates/skills.ts`: `skills/*/SKILL.md`. Run `pnpm gen:skill` after editing it.
- `scripts/`: the standalone build, the smoke test, licences, CI's path rules (`ci-paths.ts`) the changelog fold (`changelog.ts`) and the release's version fields and changelog check (`release.ts`).

## Tests

- `test/` is mostly process tests: they run the test build, `dist-test/`, and a run with no build, or one older than the sources, fails naming `pnpm build` (`test/build-fresh.ts`): build, then `pnpm exec vitest run packages/cli/test/<file>`.
- `test/noninterference-*.test.ts` are the secrecy properties: two games that differ only in what is hidden give every player view the same output. They take most of the test time, and CI runs them as jobs of their own.
- `test/helpers.ts` holds the shared helpers; `test/slow.ts` scales timeouts for slow machines.
