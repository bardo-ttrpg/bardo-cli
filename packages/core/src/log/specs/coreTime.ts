import { isRecord } from "../../guards.ts";
import { endedChanges, suppliesChanges } from "../heldChanges.ts";
import {
  actions,
  any,
  endedSeen,
  hidden,
  idList,
  isIds,
  kind,
  nameIn,
  notGm,
  PASSING,
  timePassed,
  withEnded,
} from "./shared.ts";
import type { Data, PlayerSummary, StandIn } from "./types.ts";

/**
 * A time advance as a player view sees it: the time passed and what the view saw end, never the
 * GM's `--reason`, which is the GM's note, so one with a reason reads as one without and as a
 * stand-in (timePassed) does (review m10-fixes-10 P3-3). The reason closes the line it shows in.
 */
const advanced = (s: PlayerSummary<Data>): string => {
  const { reason } = s.data;
  const why = typeof reason === "string" && reason !== "" ? ` (${reason})` : "";
  const cut = (line: string) =>
    why !== "" && line.endsWith(why) ? line.slice(0, -why.length) : line;
  return typeof s.data.shown === "string"
    ? `${cut(s.data.shown)}${endedSeen(s)}`
    : cut(s.e.summary);
};

/** Names as a sentence's subject: "A", "A and B", "A, B and C". */
const listed = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** What one party member saw of a move: some of the movers leave where they stand, or arrive there. */
interface Sight {
  readonly by: readonly string[];
  readonly movers: readonly string[];
  readonly leaves: boolean;
}
const isSight = (x: unknown): x is Sight =>
  isRecord(x) &&
  isIds(x.by) &&
  isIds(x.movers) &&
  (x.movers as unknown[]).length > 0 &&
  typeof x.leaves === "boolean";
/**
 * A move or a journey: to those who went, the whole of it; to those who saw some of them set out
 * from where they stand or arrive there (`sights`), a witness line alone: "<names> leaves." or
 * "<names> arrives.", as the view knows them, and the conditions it saw end meanwhile. It names
 * no other place, no leg and no reason (review m10-fixes-6 P1-1), and reads `move` whether it
 * was a move or a journey, naming only the movers the view saw. When it ran the clock, the time
 * passed follows as `time advance` words it (`passedText`): every clock movement a player view
 * shows reads alike.
 */
function movedSeen(s: PlayerSummary<Data>): string | StandIn | null {
  if (s.witnessed(s.data.witnesses)) return withEnded(s);
  const seen = (Array.isArray(s.data.sights) ? s.data.sights : []).filter(
    (x): x is Sight => isSight(x) && s.witnessed(x.by),
  );
  // an event older than the record of who watched shows to none, as it did then
  if (seen.length === 0)
    return Array.isArray(s.data.sights) ? timePassed(s) : null;
  const name = nameIn(s);
  const names = [...new Set(seen.flatMap((x) => x.movers))];
  const lines = seen.map((x) => {
    const one = x.movers.length === 1;
    const verb = x.leaves
      ? one
        ? "leaves"
        : "leave"
      : one
        ? "arrives"
        : "arrive";
    return `${listed(x.movers.map(name))} ${verb}.`;
  });
  const ended = endedSeen(s);
  const seenLines = [...new Set(lines)].join(" ");
  // the clock it ran is announced as every clock movement is: as time advance words it
  return {
    command: "move",
    summary:
      typeof s.data.passed === "string"
        ? `${seenLines} ${s.data.passed}${ended}`
        : `${seenLines}${ended ? ` ${ended.slice(2)}.` : ""}`,
    names,
  };
}

export const moveSpecs = ["move", "travel"].map((command) =>
  kind({
    command,
    action: "*",
    module: "core",
    gate: "play",
    writes: PASSING,
    parse: any,
    player: movedSeen,
    actors: (d) => idList(d.movers),
    visits: true,
    held: (d) => [...endedChanges(d), ...suppliesChanges(d)],
    meets: true,
    unrecorded: (d) => !Array.isArray(d.sights),
  }),
);

export const timeSpecs = actions(
  ["advance", "schedule", "cancel"],
  {
    command: "time",
    module: "core",
    gate: "play",
    writes: PASSING,
    parse: any,
    player: hidden,
  },
  {
    advance: { player: advanced, held: endedChanges, meets: true },
    // a public consequence is the party's, as its list (time schedule --list) is; a GM-only one is not
    schedule: { player: notGm },
    cancel: { player: notGm },
  },
);
