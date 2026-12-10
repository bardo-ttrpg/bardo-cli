import {
  type CalendarDef,
  defaultEngine,
  type EncounterView,
  type EncounterWorld,
  encounterView,
  isModuleOn,
  type Lens,
  parseEngine,
} from "@bardo/core";
import { Effect } from "effect";
import type { Store } from "../store.ts";
import { calendarOf } from "./shared.ts";
import { tableFiles } from "./tableLines.ts";
import { loadWorld } from "./worldLines.ts";

/** What an encounter check reads: the tables, the world (with its module on), the people and the calendar. */
export const encounterWorld = (store: Store) =>
  Effect.gen(function* () {
    const config = yield* store.config;
    const { map } = yield* store.entities;
    const { calendar } = yield* calendarOf(store);
    const w = isModuleOn(config, "world")
      ? yield* loadWorld(store, store.read, { history: false })
      : null;
    const engine = parseEngine(yield* store.state) ?? defaultEngine;
    return {
      files: yield* tableFiles(store),
      world: w && !w.broken ? w.world : null,
      entities: map,
      calendar,
      ...(engine.weather ? { weather: engine.weather } : {}),
    } satisfies EncounterWorld;
  });

/** Whether time passing checks for encounters: the module is on. */
export const checksEncounters = (store: Store) =>
  Effect.map(store.config, (c) => isModuleOn(c, ENCOUNTERS));

/** The GM reply's lines for the checks an event made. */
export const encounterLines = (d: { readonly encounters?: EncounterView }) =>
  (d.encounters ?? []).map(
    (e) =>
      `Encounter check at ${e.place.name}, ${e.at.text}${e.offscreen ? " (off screen)" : ""}: ${e.table} ${e.total} against ${e.chance}%${e.hit ? `: an encounter: ${e.entry ?? "(the table gave nothing)"}` : ", nothing"}.`,
  );

/** The checks of an event in the view's reply: the GM's alone. */
export const encountersShown = (
  o: { readonly encounters?: Parameters<typeof encounterView>[0] },
  lens: Lens,
  calendar: CalendarDef | null,
) => encounterView(o.encounters, lens, calendar);

export const ENCOUNTERS = "encounters";
