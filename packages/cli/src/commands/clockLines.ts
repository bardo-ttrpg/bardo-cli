import {
  type Claim,
  clockValue,
  defaultEngine,
  formatDuration,
  minutesPerDay,
  type ProgressClock,
  parseEngine,
  questVisible,
  seenClockValues,
  sightLogOf,
} from "@bardo/core";
import { Effect } from "effect";
import type { Store } from "../store.ts";
import { peopleView } from "./people.ts";
import { calendarOf } from "./shared.ts";
import { questsOf, threadsOf } from "./storyFiles.ts";

/** A clock as a view shows it. Its keys are compounds: none is a word a secret may hold. */
interface ClockShown {
  readonly clockId: string;
  readonly clockName: string;
  readonly clockValue: number;
  readonly clockSegments: number;
  readonly clockFull: boolean;
  readonly clockEvery?: string;
  readonly clockQuest?: string;
  readonly clockThread?: string;
  readonly clockFaction?: string;
  /** The GM view's alone: a GM clock. */
  readonly gmOnly?: true;
}

/**
 * The clocks `spec` sees: in the GM view every one, as it is; in a player view only the public
 * ones, each at the value its sight log believes (the party keeps the value it last saw), and
 * each attachment only when the view sees what it is attached to.
 */
export const clocksSeen = (
  store: Store,
  spec: Parameters<typeof peopleView>[1],
) =>
  Effect.gen(function* () {
    const people = yield* peopleView(store, spec);
    const { lens } = people;
    const engine = parseEngine(yield* store.state) ?? defaultEngine;
    const { calendar } = yield* calendarOf(store);
    const day = minutesPerDay(calendar);
    const gm = lens.kind === "gm";
    const quests = yield* questsOf(store);
    const threads = yield* threadsOf(store);
    const { events, dice } = yield* store.logs;
    const values = gm
      ? new Map<string, number>()
      : seenClockValues(
          sightLogOf(lens, {
            events: events.lines,
            dice: dice.lines,
            claims: people.claims as readonly Claim[],
          }),
        );
    const shows = {
      quest: (id: string) => {
        const q = quests.find((x) => x.id === id);
        return q !== undefined && questVisible(q, lens, people.claims);
      },
      thread: (id: string) => threads.some((t) => t.id === id && (gm || !t.gm)),
      faction: (id: string) => people.factions.some((f) => f.header.id === id),
    };
    const shown = (c: ProgressClock): ClockShown => {
      const value = gm ? c.value : (values.get(c.id) ?? 0);
      return {
        clockId: c.id,
        clockName: c.name,
        clockValue: value,
        clockSegments: c.segments,
        clockFull: value >= c.segments,
        ...(c.every === undefined
          ? {}
          : { clockEvery: formatDuration(c.every, day) }),
        ...(c.quest && shows.quest(c.quest) ? { clockQuest: c.quest } : {}),
        ...(c.thread && shows.thread(c.thread)
          ? { clockThread: c.thread }
          : {}),
        ...(c.faction && shows.faction(c.faction)
          ? { clockFaction: c.faction }
          : {}),
        ...(gm && c.gm ? { gmOnly: true as const } : {}),
      };
    };
    return {
      lens,
      clocks: (engine.clocks ?? []).filter((c) => gm || !c.gm).map(shown),
    };
  });

/** One clock as a line: `the-ritual: The ritual 4/6, a segment every 1d (quest q1)`. */
export const clockText = (c: ClockShown) =>
  `${c.clockId}: ${c.clockName} ${clockValue(c.clockValue, c.clockSegments)}${c.clockEvery ? `, a segment every ${c.clockEvery}` : ""}${[
    c.clockQuest ? `quest ${c.clockQuest}` : "",
    c.clockThread ? `thread ${c.clockThread}` : "",
    c.clockFaction ? `faction ${c.clockFaction}` : "",
  ]
    .filter(Boolean)
    .map((x) => ` (${x})`)
    .join("")}${c.gmOnly ? " [GM only]" : ""}`;
