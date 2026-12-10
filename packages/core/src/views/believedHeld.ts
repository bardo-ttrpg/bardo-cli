import type { EngineState, Timer } from "../state.ts";
import { shownTimer } from "../time/masks.ts";
import { timeLeft } from "../time/timers.ts";
import type { Entity } from "../world.ts";
import { believedConditions, type HeldHistory } from "./held.ts";

/** What a scene needs to say how long a timed condition has left. */
export interface SceneTiming {
  readonly engine: EngineState;
  readonly minutesPerDay: number;
}

/**
 * The end learn --condition told `learners` of a condition (state.ts Told): the soonest of those
 * that are the view's latest news of it (ConditionBelief.told). Their belief ends then, so the
 * view shows the time it has left, as one they saw does.
 */
const toldTimer = (
  engine: EngineState,
  holder: string,
  condition: string,
  learners: readonly string[],
): Timer | null => {
  const told = (engine.told ?? []).filter(
    (t) =>
      t.holder === holder &&
      t.condition === condition &&
      t.learners.some((l) => learners.includes(l)),
  );
  const rounds = told.flatMap((t) => (t.round === undefined ? [] : [t.round]));
  if (rounds.length) return { holder, condition, round: Math.min(...rounds) };
  const minutes = told.flatMap((t) =>
    t.minute === undefined ? [] : [t.minute],
  );
  return minutes.length
    ? { holder, condition, minute: Math.min(...minutes) }
    : null;
};

/**
 * The conditions `viewers` believe `e` has (believedConditions), each with the time it has left in
 * their scene: the time learn --condition told one of them while that is their latest news of it,
 * else the party's world's (time/masks.ts) where they saw the latest change.
 */
export const believedHeld = (
  e: Entity,
  viewers: readonly string[],
  timing: SceneTiming | undefined,
  history: HeldHistory,
): {
  readonly conditions: readonly string[];
  readonly left: Map<string, string>;
} => {
  const belief = believedConditions(e, viewers, history, timing?.engine.masks);
  const left = new Map<string, string>();
  if (timing)
    for (const c of belief.conditions) {
      const learners = belief.told.get(c) ?? [];
      if (!learners.length && !belief.current.has(c)) continue;
      const t = timeLeft(
        learners.length
          ? toldTimer(timing.engine, e.header.id, c, learners)
          : shownTimer(timing.engine, e.header.conditions, e.header.id, c),
        timing.engine.clock,
        timing.engine.fight,
        timing.minutesPerDay,
      );
      if (t !== null) left.set(c, t);
    }
  return { conditions: belief.conditions, left };
};
