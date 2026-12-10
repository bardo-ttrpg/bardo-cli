import { isRecord } from "../../guards.ts";
import type { HeldChange } from "../heldChanges.ts";
import { SOMEONE } from "../perceived.ts";
import {
  aboutParty,
  any,
  ENTITIES,
  gmReasonOut,
  idList,
  kind,
  nameIn,
  str,
} from "./shared.ts";
import type { Data, PlayerSummary } from "./types.ts";

/** The purse counters a payment or a trade changed: a party character's alone, which are the party's. */
const purseCounters = (d: Data): HeldChange[] =>
  Array.isArray(d.counters)
    ? d.counters.flatMap((c): HeldChange[] =>
        isRecord(c) &&
        typeof c.id === "string" &&
        idList(d.party).includes(c.id) &&
        typeof c.name === "string" &&
        typeof c.after === "number"
          ? [
              {
                kind: "counter",
                holder: c.id,
                key: c.name,
                before: typeof c.before === "number" ? c.before : null,
                after: c.after,
                gm: false,
              },
            ]
          : [],
      )
    : [];

/**
 * A payment as a player view sees it: those who perceive the payer or the payee see it, and each
 * of the two they did not perceive reads `someone` (as a far giver is never named). The GM's
 * reason shows only when a party character pays or is paid.
 */
function paySeen(s: PlayerSummary<Data>): string | null {
  const { data } = s;
  const from = str(data.from);
  const to = str(data.to);
  if (!s.witnessed(data.witnesses) || from === null || to === null) return null;
  if (typeof data.money !== "string")
    return gmReasonOut(s, s.e.summary, from, to);
  const who = (id: string, seen: unknown) =>
    s.witnessed(seen) ? nameIn(s)(id) : SOMEONE;
  const reason =
    typeof data.reason === "string" && aboutParty(s, from, to)
      ? ` (${data.reason})`
      : "";
  return `${who(from, data.payerSeen)} paid ${who(to, data.payeeSeen)} ${data.money}${data.forced === true ? " [forced]" : ""}${reason}`;
}

/** A trade as a player view sees it, built from its data (review m13 P2-1); its summary for an older line. */
function tradeSeen(s: PlayerSummary<Data>): string | null {
  const { data } = s;
  if (!s.witnessed(data.witnesses)) return null;
  const who = str(data.who);
  if (typeof data.money !== "string" || who === null) return s.e.summary;
  const name = nameIn(s);
  const at = str(data.at);
  // the stack as the view names the thing, never the good as typed (fixes 1 P3-6)
  const what =
    str(data.id) === null ? String(data.good) : name(String(data.id));
  return `${name(who)} ${s.e.command === "buy" ? "bought" : "sold"} ${String(data.qty)} × ${what} for ${data.money}${at === null ? "" : ` at ${name(at)}`}${typeof data.paidMoney === "string" ? `, ${s.e.command === "buy" ? "paid" : "paid in"} ${data.paidMoney}` : ""}`;
}

// Money and trade (the economy module): those who perceive the payer, the payee or the trader
// see it; a party character's purse is the party's, an NPC's the GM's.
export const paySpec = kind<Data>({
  command: "pay",
  action: "*",
  actors: (d) => idList(d.from),
  module: "economy",
  gate: "play",
  writes: ["characters", "npcs"],
  parse: any,
  player: paySeen,
  unnamed: (s) => [
    ...(s.witnessed(s.data.payerSeen) ? [] : idList(s.data.from)),
    ...(s.witnessed(s.data.payeeSeen) ? [] : idList(s.data.to)),
  ],
  held: purseCounters,
});

export const tradeSpecs = ["buy", "sell"].map((command) =>
  kind<Data>({
    command,
    action: "*",
    actors: (d) => idList(d.who),
    module: "economy",
    gate: "play",
    writes: ENTITIES,
    parse: any,
    player: tradeSeen,
    held: purseCounters,
  }),
);
