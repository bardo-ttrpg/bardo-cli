import { type ErrorCode, isRefusal, type Refusal } from "../errors.ts";
import type { Entity } from "../world.ts";

/**
 * The refusals that say what kind of thing an id is or where it stands: the ones that tell a
 * hidden thing from a miss. Any other (a full container, a taken slot) is the GM's to read as it
 * is, and `--gm-reply` shows the rest.
 */
const KIND_OR_PLACE: ReadonlySet<ErrorCode> = new Set([
  "NOT_TOGETHER",
  "NOT_CARRIED",
  "NOT_INSIDE",
  "NOT_A_CONTAINER",
  "NOT_A_PLACE",
  "NOT_A_CHARACTER",
  "BAD_LOCATION",
]);

/** The refusals a party reply may swap for a miss's: those above, `USAGE` and a file grown too large. */
export const VEILABLE: ReadonlySet<ErrorCode> = new Set([
  ...KIND_OR_PLACE,
  "USAGE",
  "TOO_LARGE",
]);

/**
 * A refusal in a player's reply must not tell an id that names a hidden thing (an NPC or a
 * place the party has not met, a thing it does not know of) from one that names nothing
 * (issue #137). `decide` is run on the entities as they stand; when it refuses, it is run again
 * on the entities without the ones the view does not know of (`unmet`), and that refusal, the one
 * a miss gets, is the reply. A decision that succeeds without them keeps the first refusal, and so
 * does a refusal of another kind (KIND_OR_PLACE).
 */
export function veil<P>(
  decide: (entities: ReadonlyMap<string, Entity>) => P | Refusal,
  entities: ReadonlyMap<string, Entity>,
  unmet: ReadonlySet<string>,
  /** Refusals that say it too, for a command whose own `USAGE` is one. */
  also: readonly ErrorCode[] = [],
): P | Refusal {
  const first = decide(entities);
  if (
    !isRefusal(first) ||
    unmet.size === 0 ||
    (!KIND_OR_PLACE.has(first.code) && !also.includes(first.code))
  )
    return first;
  const without = decide(
    new Map([...entities].filter(([id]) => !unmet.has(id))),
  );
  return isRefusal(without) ? without : first;
}
