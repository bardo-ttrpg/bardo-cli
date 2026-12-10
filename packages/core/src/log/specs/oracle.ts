import { any, kind } from "./shared.ts";
import type { Data } from "./types.ts";

export const oracleSpec = kind<Data>({
  command: "oracle",
  action: "*",
  module: "oracle",
  gate: "play",
  writes: [],
  parse: any,
  // An answer is the table's: every player view sees it, unless it was asked with --gm.
  player: ({ e, data }) => (data.gm !== true ? e.summary : null),
  story: false,
});
