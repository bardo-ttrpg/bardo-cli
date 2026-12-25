import { type Expr, poolNames, sizeExpr } from "../dice/expr.ts";
import { own } from "../entity/entityFile.ts";
import { type Refusal, refuse } from "../errors.ts";
import type { Entity } from "../world.ts";

/** The largest stat (fact or counter) a roll may add or subtract. */
export const MAX_STAT = 1_000_000;

/** The roller's value for each named stat, or why one cannot be used. */
export function statsOf(
  names: readonly string[],
  roller: Entity | null,
): Record<string, number> | Refusal {
  const stats: Record<string, number> = {};
  if (!names.length) return stats;
  if (!roller) return refuse("STAT_NEEDS_WHO");
  for (const name of names) {
    const key = name.toLowerCase();
    const value =
      own(roller.header.facts, key) ?? own(roller.header.counters, key);
    if (value === undefined)
      return refuse(
        "UNKNOWN_STAT",
        `${roller.header.id} has no fact or counter “${key}”.`,
      );
    if (typeof value !== "number" || !Number.isSafeInteger(value))
      return refuse(
        "STAT_NOT_NUMBER",
        `${roller.header.id}'s “${key}” is not a whole number.`,
      );
    if (Math.abs(value) > MAX_STAT)
      return refuse(
        "BAD_DICE",
        Object.hasOwn(roller.header.secret, key)
          ? `${roller.header.id}'s secret “${key}” is out of range; a stat added to a roll must be between -1,000,000 and 1,000,000.`
          : `${roller.header.id}'s “${key}” is ${value}; a stat added to a roll must be between -1,000,000 and 1,000,000.`,
      );
    stats[name] = value;
  }
  return stats;
}

/**
 * Why the pools a stat sizes cannot be rolled, or null. A secret stat sizes a --gm roll only:
 * the number of dice shows its value.
 */
export function poolRefusal(
  expr: Expr,
  stats: Readonly<Record<string, number>>,
  roller: Entity | null,
  gm: boolean,
  way = "Roll it with --gm.",
): Refusal | null {
  const names = poolNames(expr);
  if (!gm && addsSecretStat(names, roller))
    return refuse(
      "BAD_DICE",
      `A secret stat sizes this pool (${names.join(", ")}), and the number of dice would show it. ${way}`,
    );
  if (sizeExpr(expr, stats) === null)
    return refuse(
      "BAD_DICE",
      `The pool sized by ${names.join(", ")} must give 1 to 50 dice, at most 100 in a roll, and no fewer than it keeps.`,
    );
  return null;
}

/**
 * Whether a roll adds one of the roller's secret stats (a fact or counter that is also under
 * secret:): its total gives the value away, so summaries leave the total out.
 */
export const addsSecretStat = (
  names: readonly string[],
  roller: Entity | null,
): boolean =>
  roller !== null &&
  names.some((n) => Object.hasOwn(roller.header.secret, n.toLowerCase()));
