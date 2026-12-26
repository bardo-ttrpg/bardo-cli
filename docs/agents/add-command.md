# Adding a command

The files a new command touches, in order. Skip what it does not need. `counter` is a small one to read along.

1. Core: the decider in `packages/core/src/commands/<name>.ts` returns a `Plan` or a refusal; export it from `src/index.ts`. New refusal codes go in `src/errors.ts`.
2. Event: the spec in `src/log/specs/` and in `EVENT_SPECS` (`src/log/registry.ts`). Type its data, as `CounterData` does (`src/log/heldChanges.ts`): the decider uses `satisfies`, readers take `Unread<...>`, because a stored line may hold anything.
3. Sight: what each viewer perceives of it, in `src/sight/perceive.ts`; the rules are in `docs/perception.md`. A player view is built in `src/playerView/` and names things through `Namer`. A change of nothing stores no event, and its reply reads like a secret change's.
4. Module: a module's command and events are listed in its spec (`src/modules/modules.ts`), with the keys and fixed values its output prints (`words`; `core/test/event-registry.test.ts` pins them).
5. CLI: the command in `packages/cli/src/commands/`, listed in `src/commands.ts`; `requireModule` first in a module's command. Every command needs a `GM_FLAGS` entry in `src/templates/gmFlags.ts`, even one with no flags.
6. Guide: `src/templates/guide.ts` (and `skills.ts`), then `pnpm gen:skill`.
7. Tests and notes: the secrecy properties (a command with no `--gm` is listed in `packages/cli/test/view-coverage.test.ts`, or has a view in `test/noninterference/play.ts`), `changes/<branch>.md`, `docs/features.md`, `GLOSSARY.md`.
