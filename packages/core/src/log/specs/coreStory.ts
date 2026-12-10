import { clockLine, clockValue } from "../../story/clocks.ts";
import { factChangesOf } from "../factChanges.ts";
import { actions, any, hidden } from "./shared.ts";
import type { Data } from "./types.ts";

interface QuestData {
  readonly kind: unknown;
  readonly owner: unknown;
  readonly gm: unknown;
}

export const questSpecs = actions<QuestData>(
  ["add", "step", "done-step", "clue", "deadline", "close"],
  {
    command: "quest",
    module: "core",
    gate: "build",
    writes: ["quests"],
    parse: (d) => ({ kind: d.kind, owner: d.owner, gm: d.gm }),
    // a --gm clue is the GM's, whatever quest it is on (review m10-fixes-5 P1-1)
    player: ({ e, data, seen }) =>
      data.gm !== true &&
      (data.kind === "main" ||
        data.kind === "side" ||
        (data.kind === "personal" && seen(data.owner)))
        ? e.summary
        : null,
  },
  // A deadline schedules what the world will do, like time schedule, so it waits.
  { deadline: { gate: "play" } },
);

// Threads: a GM-only one (--gm) shows to no player view, its close and reopen neither.
export const threadSpecs = actions<Data>(
  ["add", "close", "reopen"],
  {
    command: "thread",
    module: "core",
    gate: "build",
    writes: ["threads"],
    parse: any,
    player: ({ e, data }) => (data.gm !== true ? e.summary : null),
  },
  { close: { gate: "play" }, reopen: { gate: "play" } },
);

// Clues: no player view sees one before a character in it finds it.
export const clueSpecs = actions<Data>(
  ["add", "found"],
  {
    command: "clue",
    module: "core",
    gate: "build",
    writes: ["clues"],
    parse: any,
    player: hidden,
  },
  {
    found: {
      gate: "play",
      // the finder's knowledge, and the thread a clue the party may link points to
      writes: ["clues", "knowledge", "threads"],
      player: ({ e, data, seen }) => (seen(data.by) ? e.summary : null),
    },
  },
);

// Progress clocks, kept in the engine state. A clock's value is a fact of the clock: a public
// clock's changes but a --gm one show to the party, from the value it believed; a GM clock is no
// player view's at all.
export const clockSpecs = actions<Data>(
  ["add", "tick", "remove"],
  {
    command: "clock",
    module: "core",
    gate: "build",
    writes: [],
    parse: any,
    player: hidden,
  },
  {
    add: {
      story: false,
      facts: factChangesOf,
      player: ({ data }) =>
        data.gm === false &&
        typeof data.name === "string" &&
        typeof data.segments === "number"
          ? `Clock ${data.name}: ${clockValue(0, data.segments)}`
          : null,
    },
    tick: {
      gate: "play",
      facts: factChangesOf,
      player: ({ data, witnessed, before }) => {
        const c = factChangesOf(data)[0];
        if (
          c === undefined ||
          !witnessed(data.witnesses) ||
          typeof data.id !== "string" ||
          typeof data.name !== "string" ||
          typeof data.segments !== "number" ||
          typeof c.after !== "number"
        )
          return null;
        const was = before(data.id, c);
        return clockLine(
          data.name,
          typeof was === "number" ? was : null,
          c.after,
          data.segments,
        );
      },
    },
    remove: {
      story: false,
      player: ({ data }) =>
        data.gm === false && typeof data.name === "string"
          ? `Clock removed: ${data.name}`
          : null,
    },
  },
);
