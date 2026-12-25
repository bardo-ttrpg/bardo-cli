import type { Rng } from "../rng.ts";

export const MAX_DICE = 50;
export const MAX_SIDES = 1000;
export const MAX_MODIFIER = 1000;
/** The most extra dice one exploding die rolls, so a roll always ends. */
export const MAX_EXPLOSIONS = 10;

export interface DiceSpec {
  readonly count: number;
  /** For Fudge dice, 3: the faces -1, 0 and +1. */
  readonly sides: number;
  readonly keep: { readonly mode: "high" | "low"; readonly n: number } | null;
  readonly modifier: number;
  /** A die showing its highest face rolls one more die, up to MAX_EXPLOSIONS times (`!`). */
  readonly explode?: true;
  /** A die's first face at or below this is rolled once more, and the new face stands (`rK`). */
  readonly reroll?: number;
  /** Fudge dice (`dF`): each shows -1, 0 or +1. */
  readonly fudge?: true;
}

/** Positions in `dice` (0-based, ascending), not die faces. */
export type DieIndex = number;

/**
 * Every face rolled, in the order rolled: a die's rerolled first face, then the face that stood,
 * then the dice it exploded into. `kept` points at the faces that count; `rerolledAt` at the faces
 * a reroll replaced and `explodedAt` at the extra dice, present only when the spec rerolls or
 * explodes.
 */
export interface RollResult {
  readonly dice: readonly number[];
  readonly kept: readonly DieIndex[];
  readonly total: number;
  readonly rerolledAt?: readonly DieIndex[];
  readonly explodedAt?: readonly DieIndex[];
}

export function roll(rng: Rng, spec: DiceSpec): RollResult {
  const face = () =>
    rng.face?.(spec.sides, spec.fudge === true) ??
    (spec.fudge ? rng.int(3) - 1 : 1 + rng.int(spec.sides));
  const dice: number[] = [];
  const rerolledAt: DieIndex[] = [];
  const explodedAt: DieIndex[] = [];
  const standing: { index: DieIndex; face: number }[] = [];
  const push = (f: number) => dice.push(f) - 1;
  for (let d = 0; d < spec.count; d++) {
    let f = face();
    if (spec.reroll !== undefined && f <= spec.reroll) {
      rerolledAt.push(push(f));
      f = face();
    }
    standing.push({ index: push(f), face: f });
    if (!spec.explode) continue;
    for (let n = 0; n < MAX_EXPLOSIONS && f === spec.sides; n++) {
      f = face();
      const index = push(f);
      explodedAt.push(index);
      standing.push({ index, face: f });
    }
  }
  const keep = spec.keep;
  const kept = keep
    ? standing
        .toSorted(
          (a, b) =>
            (keep.mode === "high" ? b.face - a.face : a.face - b.face) ||
            a.index - b.index,
        )
        .slice(0, keep.n)
        .sort((a, b) => a.index - b.index)
    : standing;
  const total = kept.reduce((s, d) => s + d.face, 0) + spec.modifier;
  return {
    dice,
    kept: kept.map((d) => d.index),
    total,
    ...(spec.reroll === undefined ? {} : { rerolledAt }),
    ...(spec.explode ? { explodedAt } : {}),
  };
}

export const canonical = (s: DiceSpec) =>
  `${s.count}d${s.fudge ? "F" : s.sides}${s.explode ? "!" : ""}${s.reroll === undefined ? "" : `r${s.reroll}`}${s.keep ? `k${s.keep.mode === "high" ? "h" : "l"}${s.keep.n}` : ""}${s.modifier === 0 ? "" : s.modifier > 0 ? `+${s.modifier}` : String(s.modifier)}`;

/** The lowest and highest sum of the faces that count, before the modifier. */
export const faceRange = (s: DiceSpec) => {
  if (s.fudge) return { min: -s.count, max: s.count };
  const n = s.keep ? s.keep.n : s.count;
  return {
    min: n,
    max: n * s.sides * (s.explode ? MAX_EXPLOSIONS + 1 : 1),
  };
};

export const range = (s: DiceSpec) => {
  const r = faceRange(s);
  return { min: r.min + s.modifier, max: r.max + s.modifier };
};

/** The natural faces a rule names: the face that lifts a check to its top band, and the one that drops it to its bottom band. */
export interface Naturals {
  readonly top: number | null;
  readonly bottom: number | null;
}

/**
 * Whether the faces that count all show the rule's natural top or bottom face (a d20 showing
 * 20): "top", "bottom", or null when neither (or the roll kept no face).
 */
export function naturalOf(
  kept: readonly number[],
  n: Naturals,
): "top" | "bottom" | null {
  if (kept.length === 0) return null;
  if (n.top !== null && kept.every((f) => f === n.top)) return "top";
  if (n.bottom !== null && kept.every((f) => f === n.bottom)) return "bottom";
  return null;
}
