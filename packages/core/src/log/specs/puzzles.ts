import { factChangesOf } from "../factChanges.ts";
import { actions, any, idList, nameIn, str } from "./shared.ts";
import type { Data, PlayerSummary } from "./types.ts";

/** A puzzle's event as a player view reads it: the party's, but a GM-only puzzle's; never its solution. */
function puzzleSeen(s: PlayerSummary<Data>): string | null {
  const { data } = s;
  const id = str(data.puzzle);
  if (id === null || data.gm === true || !s.witnessed(data.witnesses))
    return null;
  const fact = (key: string) =>
    factChangesOf(data).find((c) => c.key === key)?.after ?? null;
  switch (data.action) {
    case "add":
    case "reveal":
      return `Puzzle ${id}: ${String(fact("text") ?? "")}`;
    case "hint": {
      const n = typeof data.n === "number" ? data.n : 0;
      return `Puzzle ${id}, hint ${n}: ${String(fact(`hint.${n}`) ?? "")}`;
    }
    case "attempt": {
      const by = str(data.by);
      return `${by === null ? "The party" : nameIn(s)(by)} tried “${str(data.answer) ?? ""}” on puzzle ${id}: ${data.solved === true ? "solved" : "not solved"}`;
    }
    case "solve":
      return `Puzzle ${id} solved`;
    default:
      return null;
  }
}

// M14: puzzles. What the party knows of one is facts of it (`puzzle:<id>#...`, witnessed by the
// party characters there); a GM-only puzzle's events are in no player view. Writing a puzzle
// prepares the story and builds; bringing it before the party, a hint, an answer and a solve play.
export const puzzleSpecs = actions<Data>(
  ["add", "reveal", "hint", "attempt", "solve"],
  {
    command: "puzzle",
    module: "puzzles",
    gate: "play",
    writes: [],
    parse: any,
    facts: factChangesOf,
    player: puzzleSeen,
  },
  {
    add: { gate: "build", story: false },
    reveal: { story: false },
    attempt: { writes: ["quests"], actors: (d) => idList(d.by) },
    solve: { writes: ["quests"] },
    "*": { writes: ["quests"] },
  },
);
