import { own } from "../entity/entityFile.ts";
import type { Fight } from "../state.ts";
import type { Entity } from "../world.ts";
import { currentOf, standingSide } from "./tracker.ts";

export function fightStatus(f: Fight) {
  const cur = currentOf(f);
  const standing = standingSide(f);
  return {
    round: f.round,
    turns: f.turns,
    current: cur?.id ?? null,
    order: f.order.map((c) => ({
      id: c.id,
      init: c.init,
      in: c.left === null,
      ...(c.left ? { reason: c.left.reason } : {}),
      secretInit: c.secretInit === true,
      ...(c.side ? { side: c.side } : {}),
    })),
    ...(standing === null ? {} : { standing }),
  };
}
export type FightStatus = ReturnType<typeof fightStatus>;

/** The fact or counter keys of an entity that are also under its secret: (secret stats). */
export const secretStats = (e: Entity | null | undefined): string[] =>
  e
    ? Object.keys(e.header.secret).filter(
        (k) =>
          typeof (own(e.header.facts, k) ?? own(e.header.counters, k)) ===
          "number",
      )
    : [];
