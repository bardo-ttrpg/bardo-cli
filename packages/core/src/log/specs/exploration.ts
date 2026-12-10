import { any, gmReasonOut, hidden, idList, kind, nameIn } from "./shared.ts";
import type { Data, PlayerSummary } from "./types.ts";

/** A discovery as a view reads it: `Wren found a hidden way from The Inn to the Cellar`. */
const discoverSeen = (s: PlayerSummary<Data>) => {
  const name = nameIn(s);
  const { data } = s;
  const who = typeof data.by === "string" ? name(data.by) : "The party";
  const reason =
    typeof data.reason === "string" && data.reason !== ""
      ? ` (${data.reason})`
      : "";
  return `${who} found ${data.way === true && typeof data.from === "string" ? `a hidden way from ${name(data.from)} to ${name(String(data.to))}` : `the secret place ${name(String(data.to))}`}${reason}`;
};

// M14: a place made secret: nobody sees it.
export const hideSpec = kind({
  command: "hide",
  action: "*",
  module: "exploration",
  gate: "build",
  writes: ["places"],
  parse: any,
  player: hidden,
});

// M14: a hidden way or a secret place found. Those there see it, and learn it (Sight.discovered).
export const discoverSpec = kind<Data>({
  command: "discover",
  action: "*",
  actors: (d) => idList(d.by),
  module: "exploration",
  gate: "play",
  writes: ["knowledge"],
  parse: any,
  player: (s) =>
    s.witnessed(s.data.witnesses)
      ? gmReasonOut(s, discoverSeen(s), s.data.by ?? s.lens.party[0])
      : null,
});

// M14: the weather turns. Those under that sky see it (travel/sky.ts holds it over the world's).
export const weatherSpec = kind<Data>({
  command: "weather",
  action: "*",
  module: "exploration",
  gate: "play",
  writes: [],
  parse: any,
  player: (s) =>
    s.witnessed(s.data.witnesses) &&
    typeof s.data.text === "string" &&
    typeof s.data.travelPercent === "number"
      ? `The weather turns: ${s.data.text} (travel ${s.data.travelPercent}%)`
      : null,
});
