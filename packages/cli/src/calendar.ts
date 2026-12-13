import { CALENDAR_PATH, isModuleOn, readCalendar } from "@bardo/core";
import { Effect } from "effect";
import type { Store } from "./store.ts";

/** The campaign's calendar: its file when the calendar module is on, else Day N, HH:MM. */
export const calendarOf = (store: Store) =>
  Effect.gen(function* () {
    const config = yield* store.config;
    return readCalendar(
      isModuleOn(config, "calendar") ? yield* store.read(CALENDAR_PATH) : null,
    );
  });
