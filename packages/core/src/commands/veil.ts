import { type ErrorCode, isRefusal, type Refusal } from "../errors.ts";
import type { Entity } from "../world.ts";

/**
 * The refusals that say what kind of thing an id is or where it stands, or that read another
 * argument (an amount, a reason, an attitude) once the id is found: the ones that tell a hidden
 * thing from a miss. Any other (a full container, a taken slot) is the GM's to read as it is, and
 * `--gm-reply` shows the rest.
 */
export const KIND_OR_PLACE: ReadonlySet<ErrorCode> = new Set([
  "NOT_TOGETHER",
  "NOT_CARRIED",
  "NOT_INSIDE",
  "NOT_A_CONTAINER",
  "NOT_A_PLACE",
  "NOT_A_CHARACTER",
  "BAD_LOCATION",
  // what it holds, is part of or has found: a purse, a counter, a membership, a hidden way
  "NOT_HERE",
  "NOT_ENOUGH_MONEY",
  "UNKNOWN_COUNTER",
  "NOT_A_MEMBER",
  "NOTHING_HIDDEN",
  "NOT_IN_FIGHT",
  "ALREADY_IN_FIGHT",
  "NOT_PLACEABLE",
  // a miss typed before the hidden id is read: the miss's own refusal names the first one
  "UNKNOWN_ENTITY",
  "UNKNOWN_FACTION",
  "UNKNOWN_TABLE",
  // what else was typed, read once the id is found: a miss is refused before it is read
  "BAD_TEXT",
  "BAD_AMOUNT",
  "BAD_ATTITUDE",
  "BAD_DURATION",
  "UNKNOWN_CURRENCY",
  "REASON_REQUIRED",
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
  /** Only these refusals are decided again: a command with its own reading of the others. */
  only?: readonly ErrorCode[],
): P | Refusal {
  const first = decide(entities);
  if (
    !isRefusal(first) ||
    unmet.size === 0 ||
    (only
      ? !only.includes(first.code)
      : !KIND_OR_PLACE.has(first.code) && !also.includes(first.code))
  )
    return first;
  const without = decide(
    new Map([...entities].filter(([id]) => !unmet.has(id))),
  );
  return isRefusal(without) ? without : first;
}
