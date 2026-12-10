import { actions, andNames, any, idList, kind, nameIn } from "./shared.ts";
import type { Data } from "./types.ts";

// The players module: a player's name is table information, never the fiction's, so a view of
// the story reads only that someone joined or left, playing which characters.
export const playerSpecs = actions<Data>(["add", "remove"], {
  command: "player",
  module: "players",
  gate: "build",
  writes: ["players"],
  parse: any,
  story: false,
  player: (s) => {
    const names = andNames(idList(s.data.plays).map(nameIn(s)));
    if (names === "") return null;
    return s.data.action === "remove"
      ? `A player left the table (played ${names}).`
      : `A player joined the table, playing ${names}.`;
  },
});

// A handout: every view reads that the player's characters got one; only their own views (a
// character's) read its text, which they now know.
export const handoutSpec = kind<Data>({
  command: "handout",
  action: "*",
  module: "players",
  gate: "play",
  writes: ["handouts", "knowledge"],
  parse: any,
  player: (s) => {
    const chars = idList(s.data.characters);
    const names = andNames(chars.map(nameIn(s)));
    if (names === "") return null;
    const own = s.lens.kind === "character" && chars.some((c) => s.seen(c));
    return own && typeof s.data.text === "string"
      ? `${names} got a handout: ${s.data.text}`
      : `${names} got a handout.`;
  },
});
