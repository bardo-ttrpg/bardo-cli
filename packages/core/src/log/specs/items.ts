import { factChangesOf } from "../factChanges.ts";
import { actions, any, gmReasonOut, idList, nameIn, str } from "./shared.ts";
import type { Data, PlayerSummary } from "./types.ts";

/** An item rolled as a player view sees it, built from its data (review m13 P2-1). */
function itemSeen(s: PlayerSummary<Data>): string | null {
  const { data } = s;
  if (data.gm === true || !s.witnessed(data.witnesses)) return null;
  const id = str(data.id);
  if (typeof data.bits !== "string" || id === null)
    return gmReasonOut(s, s.e.summary, data.who);
  const name = nameIn(s);
  const to = str(data.to);
  const at = str(data.at);
  const where =
    to !== null
      ? `it went to ${name(to)}`
      : at !== null
        ? `it lies at ${name(at)}`
        : "";
  const why =
    typeof data.reason === "string" && data.reason !== ""
      ? ` (${data.reason})`
      : "";
  return gmReasonOut(
    s,
    `${name(id)} was rolled on ${String(data.tableName)} (${String(data.dice)}): ${String(data.total)}: ${name(id)}${data.bits}; ${where}${why}`,
    data.who,
  );
}

// An item rolled on a table and made (the items module): a --gm one shows to no player view;
// another to those who perceive the new thing, who learn its rarity and value.
export const itemSpecs = actions<Data>(["roll"], {
  command: "item",
  module: "items",
  gate: "play",
  writes: ["things"],
  parse: any,
  facts: factChangesOf,
  player: itemSeen,
  actors: (d) => idList(d.who),
});
