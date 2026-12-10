# packages/core

Bardo's game logic, bundled into the CLI. The root `AGENTS.md` comes first; this adds what is particular to core.

## Where things are

Paths are under `packages/core/src/`.

- `commands/`: one decider per command (`decideClockAdd`, `decideRoll`, ...). A decider takes the command's input, what the CLI read for it and a `CommitContext` (`world.ts`: the new event's number, the times, the engine state) and returns a `Plan` (`plan.ts`: the files to write, the rolls, the new state, the output and warnings) or a refusal. It reads and writes nothing itself.
  `commands/` is a leaf: nothing in core outside it imports from it, only `index.ts` re-exports it (Biome's `noRestrictedImports` refuses `../commands/...`). What a command shares with another module lives in that module's folder (`story/sessionLog.ts`, `knowledge/write.ts`, `knowledge/beliefs.ts`, `tables/rolling.ts`, `sight/history.ts`, ...), and the command imports it from there.
- `log/`: the event log. `registry.ts` (`EVENT_SPECS`) is the one table of event kinds, listing the specs in a fixed order; the specs themselves live in `log/specs/`, one file per optional module that has events (`combat.ts`, `economy.ts`, ...) and the core ones by topic (`coreSession.ts`, `coreStory.ts`, `coreEntities.ts`, `coreTime.ts`, `coreRolls.ts`, `coreTelling.ts`), with the types in `specs/types.ts` and the helpers they share in `specs/shared.ts`. A new event kind's spec goes in its module's file and into the list in `registry.ts`. Each names its module, whether it waits for session zero, the files it may write, how its data parses and what a player's history shows of it. It is the one table for an event's module, gate, files, parsing and history; what each viewer perceives of an event is decided per command in `sight/perceive.ts`, so a new event kind is added to both.
- Secrecy: `views/lens.ts` (a viewer's lens: what it redacts to `[hidden]`), `sight/perceive.ts` (what each viewer perceived of an event, stored with the event; ADR 0007), `playerView/` (the player views, built from sights alone), `secrets.ts`, `knowledge/`.
- The world: `world/` (generation, packs, ways, weather), `sim/` (the daily tick; ADR 0006), `time/`, `travel/`.
- The rest of the game: `rules/`, `dice/`, `fight/`, `economy/`, `encounters/`, `tables/`, `oracle/`, `languages/`, `players/`, `safety/`, `story/` (quests, clocks, threads), `campaign/` (`bardo.json`, file kinds), `entity/` (entity files), `modules/` (the modules a campaign switches on; ADR 0004).
- `index.ts` is the package's one entry: the CLI imports `@bardo/core`, never a file inside it.

## Invariants

- No filesystem, clock, randomness, process or command line. Biome refuses `fs`, `fs/promises`, `os`, `path`, `process`, `crypto` and `child_process` here (bare or with `node:`), `@effect/platform-node` and `effect/cli` with anything under them, and refuses an import cycle between files. The time comes in through `CommitContext`, randomness through an `Rng`.
- `playerView/` imports only its own folder, `sight/sight.ts` and `guards.ts` (`packages/cli/test/invariants-player-view-boundary.test.ts`). A player view that reads an event, the store or an entity file is a leak waiting to happen.
- What a player view may show is in `docs/perception.md`; the small leaks Bardo accepts are in `SECURITY.md`.

## Tests

`packages/core/test/`: unit and fast-check property tests on the source, with no build: `pnpm exec vitest run packages/core`. The CLI's process tests (`packages/cli/test/`) cover core through `bardo` as well.
