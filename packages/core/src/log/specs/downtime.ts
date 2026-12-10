import { isRecord } from "../../guards.ts";
import { endedChanges, rollEventChanges } from "../heldChanges.ts";
import {
  andNames,
  any,
  endedSeen,
  idList,
  kind,
  nameIn,
  PASSING,
  str,
  timePassed,
} from "./shared.ts";
import type { Data, PlayerSummary, StandIn } from "./types.ts";

/**
 * What a downtime changed, as a check's effects are read (rollEventChanges): each result on the
 * one who did it, seen by those who stood with them; an NPC's (gm) by nobody.
 */
const downtimeChanges = (d: Data) => {
  const fx =
    isRecord(d.effects) && Array.isArray(d.effects.applied)
      ? d.effects.applied
      : [];
  return fx.flatMap((a) =>
    isRecord(a) && typeof a.who === "string"
      ? rollEventChanges({
          effects: { applied: [a] },
          gm: d.gm,
          seen: d.seen,
          who: a.who,
          reason: null,
        })
      : [],
  );
};

/**
 * A downtime as a player view sees it: a party character's, to those who see them, with each
 * period's roll and band, what its cost and results changed (counters from the value the view
 * believed, a secret one only that it changed; conditions from what it knew) and the reason, then
 * the time passed. Anyone else's, and to anyone else, is the time passing alone (timePassed).
 */
function downtimeSeen(s: PlayerSummary<Data>): string | StandIn | null {
  const { data } = s;
  const doers = idList(data.doers ?? data.who);
  if (
    doers.length === 0 ||
    data.party !== true ||
    !(s.witnessed(doers) || s.witnessed(data.seen))
  )
    return timePassed(s);
  const name = nameIn(s);
  const periods = Array.isArray(data.periods) ? data.periods : [];
  const rolled = periods
    .flatMap((p) =>
      isRecord(p) && typeof p.total === "number"
        ? [
            `${doers.length > 1 && typeof p.who === "string" ? `${name(p.who)} ` : ""}${p.total}${typeof p.band === "string" ? ` ${p.band}` : ""}`,
          ]
        : [],
    )
    .join(", ");
  const fx =
    isRecord(data.effects) && Array.isArray(data.effects.applied)
      ? data.effects.applied
      : [];
  const counters = new Map<
    string,
    { before: number | null; after: number; secret: boolean; holder: string }
  >();
  const conditions = new Map<
    string,
    { holder: string; condition: string; had: boolean; has: boolean }
  >();
  for (const a of fx) {
    if (!isRecord(a) || typeof a.who !== "string") continue;
    if (
      a.kind === "counter" &&
      typeof a.counter === "string" &&
      typeof a.after === "number"
    ) {
      const key = `${a.who}\u0000${a.counter}`;
      const was = counters.get(key);
      counters.set(key, {
        holder: a.who,
        before: was
          ? was.before
          : s.counterBefore(
              a.who,
              a.counter,
              typeof a.before === "number" ? a.before : null,
            ),
        after: a.after,
        secret: a.secret === true,
      });
    } else if (a.kind === "condition" && typeof a.condition === "string") {
      const key = `${a.who}\u0000${a.condition}`;
      const was = conditions.get(key);
      conditions.set(key, {
        holder: a.who,
        condition: a.condition,
        had: was ? was.had : s.knew(a.who, a.condition),
        has: a.op === "add",
      });
    }
  }
  const parts = [
    ...[...counters.entries()].map(([key, c]) => {
      const counter = key.split("\u0000")[1] ?? "";
      const whose = doers.length > 1 ? `${name(c.holder)} ` : "";
      return c.secret
        ? `${whose}${counter} changed`
        : `${whose}${counter} ${c.before === null ? "set" : c.before} to ${c.after}`;
    }),
    ...[...conditions.values()].map(
      (c) =>
        `${name(c.holder)} ${c.has ? (c.had ? "is still" : "is now") : c.had ? "is no longer" : "is not"} ${c.condition}`,
    ),
  ];
  const why =
    typeof data.reason === "string" && data.reason !== ""
      ? ` (${data.reason})`
      : "";
  const passed = typeof data.passed === "string" ? ` ${data.passed}` : "";
  return `${andNames(doers.map(name))} spent the time on ${str(data.activity) ?? "downtime"}${why}: ${str(data.check) ?? "a check"} ${rolled}${parts.length ? `; ${parts.join("; ")}` : ""}.${passed}${endedSeen(s)}`;
}

// M14: downtime, one event: the clock runs its span and each period's check is rolled, its cost
// and results applied. A party character's is theirs and the party's; an NPC's is the GM's.
export const downtimeSpec = kind<Data>({
  command: "downtime",
  action: "*",
  module: "downtime",
  gate: "play",
  writes: PASSING,
  parse: any,
  player: downtimeSeen,
  actors: (d) => (d.party === true ? idList(d.doers ?? d.who) : []),
  held: (d) => [...downtimeChanges(d), ...endedChanges(d)],
  meets: true,
});
