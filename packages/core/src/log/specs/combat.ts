import { fightEndText } from "../../fight/tally.ts";
import { isRecord } from "../../guards.ts";
import { endedChanges, joinEventChanges } from "../heldChanges.ts";
import { endedWords } from "../heldText.ts";
import {
  actions,
  any,
  ENTITIES,
  gmReasonOut,
  ifWitnessed,
  isIds,
  nameIn,
  PASSING,
  str,
  summary,
  timePassed,
  withEnded,
} from "./shared.ts";
import type { Data, PlayerSummary } from "./types.ts";

/**
 * A fight's turn: to those who see it, its round as they count it, from the rounds they were
 * shown (review m10-fixes-9 P2-1); to the rest, the time it ran (timePassed).
 */
const turnSeen = (s: PlayerSummary<Data>) => {
  if (!s.witnessed(s.data.witnesses)) return timePassed(s);
  const line = withEnded(s);
  const count = s.fightCount();
  if (typeof s.data.round !== "number" || count === null) return line;
  return line.replace(/^Round \d+:/, `Round ${count.round}:`);
};

/** A fight's end as a player view sees it: the tally of what it saw (fightEndText), and the conditions it saw end. */
function fightEnd(s: PlayerSummary<Data>): string | null {
  if (!s.witnessed(s.data.witnesses)) return null;
  const d = s.data;
  if (!Array.isArray(d.checks)) return s.e.summary;
  // the rounds and turns the view was shown (review m10-fixes-9 P2-1)
  const counted = s.fightCount() ?? {
    round: typeof d.rounds === "number" ? d.rounds : 0,
    turns: typeof d.turns === "number" ? d.turns : 0,
  };
  const text = fightEndText(
    {
      rounds: counted.round,
      turns: counted.turns,
      note: str(d.note),
      checks: d.checks.filter(isWitnessed),
      hits: (Array.isArray(d.hits) ? d.hits : []).filter(isHit),
    },
    s.lens.viewers,
    nameIn(s),
  );
  return `${text}${endedWords(d.ended, (h, c, w, told) => s.knew(h, c, told) && s.witnessed(w), nameIn(s))}`;
}

const isWitnessed = (x: unknown): x is { gm: boolean; sides: string[] } =>
  isRecord(x) &&
  typeof x.gm === "boolean" &&
  isIds(x.sides) &&
  (x.seen === undefined || isIds(x.seen));
const isHit = (
  x: unknown,
): x is {
  gm: boolean;
  sides: string[];
  from: string;
  to: string;
  counter: string;
  amount: number;
  secret: boolean;
} =>
  isRecord(x) &&
  isWitnessed(x as unknown) &&
  typeof x.from === "string" &&
  typeof x.to === "string" &&
  typeof x.counter === "string" &&
  typeof x.amount === "number" &&
  typeof x.secret === "boolean";

export const fightSpecs = actions(
  ["start", "turn", "join", "leave", "end", "settings"],
  {
    command: "fight",
    module: "combat",
    gate: "play",
    writes: [],
    parse: any,
    player: ifWitnessed,
  },
  {
    // A new round may run the clock (combat.round): what passing time writes, and conditions ending.
    // Bringing back a combatant a check took out, then the same check again, is a re-roll.
    join: {
      held: joinEventChanges,
      handChange: true,
      player: (s) =>
        s.witnessed(s.data.witnesses)
          ? gmReasonOut(s, s.e.summary, s.data.id)
          : null,
    },
    start: {
      player: (s) =>
        s.witnessed(s.data.witnesses)
          ? gmReasonOut(
              s,
              s.e.summary,
              ...(Array.isArray(s.data.combatants) ? s.data.combatants : []),
            )
          : null,
    },
    // the durations in rounds the leaver held end with it, in the files it writes
    leave: {
      writes: ENTITIES,
      player: (s) =>
        s.witnessed(s.data.witnesses)
          ? gmReasonOut(s, withEnded(s), s.data.id)
          : null,
      held: endedChanges,
    },
    turn: {
      writes: PASSING,
      player: turnSeen,
      held: endedChanges,
      meets: true,
    },
    // The conditions that last rounds of the fight end with it. Its tally counts what each view saw.
    end: { writes: ENTITIES, player: fightEnd, held: endedChanges },
    // How fights go (bardo.json combat): setting the game up, not playing it, and nothing
    // happening in the story, so a roll repeated across it is a re-roll.
    settings: {
      writes: ["config"],
      gate: "build",
      player: summary,
      story: false,
    },
  },
);
