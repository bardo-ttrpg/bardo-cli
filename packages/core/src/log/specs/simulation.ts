import { any, ENTITIES, hidden, kind } from "./shared.ts";

// M16: the agent overrules one thing the world did (sim/overrule.ts): the GM's alone, seen by nobody
export const overruleSpec = kind({
  command: "overrule",
  action: "*",
  module: "simulation",
  gate: "play",
  writes: [...ENTITIES, "chronicle"],
  parse: any,
  player: hidden,
});
