import {
  bardoWrote,
  isRefusal,
  LIMITS_PATH,
  limitsNow,
  limitsShownText,
  limitsUnreadableLine,
  pauseOf,
  readSessionZero,
} from "@bardo/core";
import { Effect } from "effect";
import { fromRefusal } from "../errors.ts";
import type { Store } from "../store.ts";
/** The campaign's limits, or why its limits file cannot be read. */
export const limitsRead = (store: Store) =>
  Effect.gen(function* () {
    const text = yield* store.read(LIMITS_PATH);
    const gate = yield* store.setupWorld;
    const zero = readSessionZero(gate.sessionZeroText, gate.phase);
    return limitsNow(
      text,
      isRefusal(zero) ? null : zero,
      bardoWrote(gate.events, LIMITS_PATH),
    );
  });

/** The campaign's limits: its limits file, or an older campaign's session-zero answer as one line. */
export const limitsOfCampaign = (store: Store) =>
  Effect.gen(function* () {
    const now = yield* limitsRead(store);
    if (isRefusal(now)) return yield* fromRefusal(now);
    return now;
  });

/**
 * The limits as every session shows them first; null for none. Never fails a view, and never
 * shows nothing for a limits file it cannot read: it says so where the limits go.
 */
export const limitsShown = (store: Store) =>
  Effect.gen(function* () {
    const text = yield* Effect.result(store.read(LIMITS_PATH));
    if (text._tag === "Failure") return limitsUnreadableLine([]);
    const gate = yield* Effect.result(store.setupWorld);
    const zero =
      gate._tag === "Success"
        ? readSessionZero(gate.success.sessionZeroText, gate.success.phase)
        : null;
    return limitsShownText(
      text.success,
      zero === null || isRefusal(zero) ? null : zero,
      gate._tag === "Success" && bardoWrote(gate.success.events, LIMITS_PATH),
    );
  });

/** Whether the game is paused now, for the views that say so. */
export const pausedNow = (store: Store) =>
  Effect.gen(function* () {
    const r = yield* Effect.result(store.setupWorld);
    return r._tag === "Success" ? pauseOf(r.success.events) : null;
  });

export const PAUSED_LINE =
  "The game is paused (a safety stop): stop the scene and check in with the players; bardo resume when the table is ready.";
