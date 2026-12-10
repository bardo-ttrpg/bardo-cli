import { memberLine } from "../../playerView/bonds.ts";
import { factChangesOf } from "../factChanges.ts";
import { actions, any, ENTITIES, hidden } from "./shared.ts";
import type { Data, PlayerSummary } from "./types.ts";

// Factions (the factions module). A faction added without --gm is one the party has heard of;
// a membership is a fact of its member, shown as a set's is, from what the view believed.
export const factionSpecs = actions<Data>(
  ["add", "join", "leave"],
  {
    command: "faction",
    module: "factions",
    gate: "build",
    writes: [...ENTITIES],
    parse: any,
    player: hidden,
  },
  {
    add: {
      writes: ["factions"],
      player: ({ data, lens }) =>
        data.gm !== true && typeof data.id === "string"
          ? `${lens.display(data.id).name} is a faction the party has heard of`
          : null,
    },
    ...Object.fromEntries(
      (["join", "leave"] as const).map((action) => [
        action,
        {
          facts: factChangesOf,
          player: ({ data, witnessed, before, lens }: PlayerSummary<Data>) => {
            if (
              !witnessed(data.witnesses) ||
              typeof data.id !== "string" ||
              typeof data.faction !== "string"
            )
              return null;
            const id = data.id;
            const c = factChangesOf(data)[0];
            return c === undefined
              ? null
              : memberLine(
                  lens.display(id).name,
                  lens.display(data.faction).name,
                  before(id, c),
                  c.after,
                );
          },
        },
      ]),
    ),
  },
);
