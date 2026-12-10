import { actions, any, ENTITIES, hidden } from "./shared.ts";

export const worldSpecs = actions(["seed", "pack", "routine", "resume"], {
  command: "world",
  module: "world",
  gate: "build",
  writes: [
    ...ENTITIES,
    "config",
    "calendar",
    "pack",
    "geography",
    "history",
    "markets",
    "atlas",
  ],
  parse: any,
  player: hidden,
});
