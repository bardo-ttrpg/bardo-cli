import {
  CALENDAR_PATH,
  type CampaignConfig,
  defaultEngine,
  encounterList,
  leftStranded,
  minutesPerDay,
  PACK_PATH,
  PLAYERS_PATH,
  parseEngine,
  type SwitchedState,
  staleState,
  stillNeeded,
} from "@bardo/core";
import { Effect } from "effect";
import type { Store } from "../store.ts";
import { calendarOf } from "./shared.ts";
import { questsOf } from "./storyFiles.ts";
import { tableFiles } from "./tableLines.ts";

/** What the modules among `ids` that are on still need. `gm`: the reply may tell of GM-only tables. */
export const needsOf = (
  store: Store,
  config: CampaignConfig,
  gm: boolean,
  ids?: readonly string[],
) =>
  Effect.gen(function* () {
    let activityRule = false;
    for (const name of yield* store.listMarkdown("rules"))
      if (
        /^bardo:\s*activity\s*$/m.test(
          (yield* store.read(`rules/${name}`)) ?? "",
        )
      )
        activityRule = true;
    return stillNeeded(
      config,
      {
        calendarFile: (yield* store.read(CALENDAR_PATH)) !== null,
        packFile: (yield* store.read(PACK_PATH)) !== null,
        encounterTables: gm
          ? encounterList(yield* tableFiles(store), true).length > 0
          : null,
        activityRule,
        players: (yield* store.read(PLAYERS_PATH)) !== null,
      },
      ids,
    );
  });

const switchedState = (store: Store) =>
  Effect.gen(function* () {
    const { map } = yield* store.entities;
    const { calendar } = yield* calendarOf(store);
    const { events } = yield* store.logs;
    return {
      entities: map,
      engine: parseEngine(yield* store.state) ?? defaultEngine,
      quests: yield* questsOf(store),
      events: events.lines,
      minutesPerDay: minutesPerDay(calendar),
    } satisfies SwitchedState;
  });

/** For a switch's GM reply: what the switched modules leave stale (on) or stranded (off). */
export const switchStateOf = (
  store: Store,
  on: boolean,
  ids: readonly string[],
) =>
  Effect.map(switchedState(store), (s) =>
    on ? staleState(ids, s) : leftStranded(ids, s),
  );
