import type { Rng } from "../rng.ts";
import {
  canonical as canonicalDice,
  type DiceSpec,
  type DieIndex,
  faceRange,
  MAX_DICE,
  MAX_EXPLOSIONS,
  MAX_MODIFIER,
  MAX_SIDES,
  roll as rollDice,
} from "./dice.ts";

export const MAX_EXPR_CHARS = 64;
export const MAX_TERMS = 8;
export const MAX_TOTAL_DICE = 100;

export type Term =
  | {
      readonly sign: 1 | -1;
      readonly kind: "dice";
      readonly spec: DiceSpec;
      readonly pool?: number;
      /** The stat that sizes the pool (`{agi}d6`): `spec.count` is 1 until sizeExpr sets it. */
      readonly countStat?: string;
    }
  | { readonly sign: 1 | -1; readonly kind: "number"; readonly value: number }
  | { readonly sign: 1 | -1; readonly kind: "stat"; readonly name: string };

export interface Expr {
  readonly terms: readonly Term[];
}

export type ExprIssue =
  | "TOO_LONG"
  | "BAD_NOTATION"
  | "TOO_MANY_TERMS"
  | "COUNT_RANGE"
  | "SIDES_RANGE"
  | "KEEP_RANGE"
  | "TARGET_RANGE"
  | "MODIFIER_RANGE"
  | "REROLL_RANGE"
  | "BAD_COMBINATION"
  | "NO_DICE";

export type ParseExpr =
  { ok: true; expr: Expr } | { ok: false; code: ExprIssue };

// numbers of any length parse (the whole expression is at most MAX_EXPR_CHARS), so an
// out-of-range one is refused by its range, naming the limit, never as "not understood" (#75)
const DICE =
  /^(\d*|\{[A-Za-z][A-Za-z0-9_]{0,31}\})d(\d+|F)(!)?(?:r(\d+))?(?:k([hl])(\d+)|>=(\d+))?$/;
const NUMBER = /^\d+$/;
const STAT = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;

/** Never throws, whatever the input. */
export function parseExpr(input: unknown): ParseExpr {
  if (typeof input !== "string" || input.length > MAX_EXPR_CHARS)
    return { ok: false, code: "TOO_LONG" };
  const text = input.replace(/[ \t]+/g, "");
  if (text === "") return { ok: false, code: "BAD_NOTATION" };
  const parts = text.split(/(?=[+-])/);
  if (parts.length > MAX_TERMS) return { ok: false, code: "TOO_MANY_TERMS" };
  const terms: Term[] = [];
  let dice = 0;
  for (const [i, part] of parts.entries()) {
    let sign: 1 | -1 = 1;
    let body = part;
    if (body.startsWith("+") || body.startsWith("-")) {
      if (i === 0 && body.startsWith("+"))
        return { ok: false, code: "BAD_NOTATION" };
      sign = body.startsWith("-") ? -1 : 1;
      body = body.slice(1);
    }
    const d = DICE.exec(body);
    if (d) {
      const countStat = d[1]?.startsWith("{") ? d[1].slice(1, -1) : undefined;
      const count = d[1] === "" || countStat !== undefined ? 1 : Number(d[1]);
      const fudge = d[2] === "F";
      const sides = fudge ? 3 : Number(d[2]);
      const explode = d[3] === "!";
      if (count < 1 || count > MAX_DICE)
        return { ok: false, code: "COUNT_RANGE" };
      if (sides < 2 || sides > MAX_SIDES)
        return { ok: false, code: "SIDES_RANGE" };
      if (
        fudge &&
        (explode ||
          d[4] !== undefined ||
          d[5] !== undefined ||
          d[7] !== undefined)
      )
        return { ok: false, code: "BAD_COMBINATION" };
      if (explode && d[5] !== undefined)
        return { ok: false, code: "BAD_COMBINATION" };
      let reroll: number | undefined;
      if (d[4] !== undefined) {
        reroll = Number(d[4]);
        if (reroll < 1 || reroll >= sides)
          return { ok: false, code: "REROLL_RANGE" };
      }
      let keep: DiceSpec["keep"] = null;
      if (d[5] !== undefined) {
        const n = Number(d[6]);
        if (n < 1 || n > (countStat === undefined ? count : MAX_DICE))
          return { ok: false, code: "KEEP_RANGE" };
        keep = { mode: d[5] === "h" ? "high" : "low", n };
      }
      let pool: number | undefined;
      if (d[7] !== undefined) {
        pool = Number(d[7]);
        if (pool < 1 || pool > sides)
          return { ok: false, code: "TARGET_RANGE" };
      }
      dice += count;
      if (dice > MAX_TOTAL_DICE) return { ok: false, code: "COUNT_RANGE" };
      terms.push({
        sign,
        kind: "dice",
        spec: {
          count,
          sides,
          keep,
          modifier: 0,
          ...(explode ? { explode: true } : {}),
          ...(reroll === undefined ? {} : { reroll }),
          ...(fudge ? { fudge: true } : {}),
        },
        ...(pool === undefined ? {} : { pool }),
        ...(countStat === undefined ? {} : { countStat }),
      });
    } else if (NUMBER.test(body)) {
      const value = Number(body);
      if (value > MAX_MODIFIER) return { ok: false, code: "MODIFIER_RANGE" };
      terms.push({ sign, kind: "number", value });
    } else if (STAT.test(body)) {
      terms.push({ sign, kind: "stat", name: body });
    } else return { ok: false, code: "BAD_NOTATION" };
  }
  if (!terms.some((t) => t.kind === "dice"))
    return { ok: false, code: "NO_DICE" };
  return { ok: true, expr: { terms } };
}

export const canonicalExpr = (e: Expr) =>
  e.terms
    .map((t, i) => {
      const body =
        t.kind === "dice"
          ? termNotation(t)
          : t.kind === "number"
            ? String(t.value)
            : t.name;
      return t.sign === -1 ? `-${body}` : i === 0 ? body : `+${body}`;
    })
    .join("");

const termNotation = (t: Extract<Term, { kind: "dice" }>) => {
  const dice =
    t.countStat === undefined
      ? canonicalDice(t.spec)
      : canonicalDice(t.spec).replace(/^\d+/, () => `{${t.countStat}}`);
  return `${dice}${t.pool === undefined ? "" : `>=${t.pool}`}`;
};

/** The stats that size a pool (`{agi}d6`). */
export const poolNames = (e: Expr) => [
  ...new Set(
    e.terms.flatMap((t) =>
      t.kind === "dice" && t.countStat !== undefined ? [t.countStat] : [],
    ),
  ),
];

/** Every stat a roll reads: added to the total or sizing a pool. */
export const statNames = (e: Expr) => [
  ...new Set([
    ...e.terms.flatMap((t) => (t.kind === "stat" ? [t.name] : [])),
    ...poolNames(e),
  ]),
];

/** The expression with each pool sized from `stats`, or null when a pool is outside the dice limits. */
export function sizeExpr(
  e: Expr,
  stats: Readonly<Record<string, number>>,
): Expr | null {
  let total = 0;
  const terms: Term[] = [];
  for (const t of e.terms) {
    if (t.kind !== "dice") {
      terms.push(t);
      continue;
    }
    const { countStat, ...term } = t;
    const count =
      countStat === undefined ? t.spec.count : (stats[countStat] ?? 0);
    total += count;
    if (
      count < 1 ||
      count > MAX_DICE ||
      total > MAX_TOTAL_DICE ||
      (t.spec.keep?.n ?? 0) > count
    )
      return null;
    terms.push({ ...term, spec: { ...t.spec, count } });
  }
  return { terms };
}

export type RolledTerm =
  | {
      readonly kind: "dice";
      readonly sign: 1 | -1;
      readonly notation: string;
      readonly dice: readonly number[];
      readonly kept: readonly DieIndex[];
      readonly value: number;
      readonly pool?: number;
      /** The faces a reroll replaced (positions in `dice`), for a term that rerolls. */
      readonly rerolledAt?: readonly DieIndex[];
      /** The extra dice exploding faces added (positions in `dice`), for a term that explodes. */
      readonly explodedAt?: readonly DieIndex[];
    }
  | { readonly kind: "number"; readonly sign: 1 | -1; readonly value: number }
  | {
      readonly kind: "stat";
      readonly sign: 1 | -1;
      readonly name: string;
      readonly value: number;
    };

export interface ExprResult {
  readonly expr: string;
  readonly terms: readonly RolledTerm[];
  readonly total: number;
}

/** Rolls every dice term in order. `stats` must hold a number for every stat name. */
export function rollExpr(
  rng: Rng,
  e: Expr,
  stats: Readonly<Record<string, number>>,
): ExprResult {
  const sized = sizeExpr(e, stats);
  if (sized === null) throw new Error("rollExpr: a pool out of range");
  const terms: RolledTerm[] = e.terms.map((t, at) => {
    if (t.kind === "dice") {
      const spec = sized.terms[at];
      const r = rollDice(rng, spec?.kind === "dice" ? spec.spec : t.spec);
      const marks = {
        ...(r.rerolledAt === undefined ? {} : { rerolledAt: r.rerolledAt }),
        ...(r.explodedAt === undefined ? {} : { explodedAt: r.explodedAt }),
      };
      if (t.pool !== undefined) {
        const target = t.pool;
        const hits: DieIndex[] = r.kept.filter(
          (i) => (r.dice[i] ?? 0) >= target,
        );
        return {
          kind: "dice",
          sign: t.sign,
          notation: termNotation(t),
          dice: r.dice,
          kept: hits,
          value: hits.length,
          pool: target,
          ...marks,
        };
      }
      return {
        kind: "dice",
        sign: t.sign,
        notation: termNotation(t),
        dice: r.dice,
        kept: r.kept,
        value: r.total,
        ...marks,
      };
    }
    if (t.kind === "number")
      return { kind: "number", sign: t.sign, value: t.value };
    const value = stats[t.name];
    if (value === undefined)
      throw new Error(`rollExpr: no value for stat ${t.name}`);
    return { kind: "stat", sign: t.sign, name: t.name, value };
  });
  const total = terms.reduce((s, t) => s + t.sign * t.value, 0);
  return { expr: canonicalExpr(e), terms, total };
}

/**
 * The lowest and highest total an expression can make, or null when it adds a named stat
 * (unknown until someone rolls).
 */
export function exprRange(e: Expr): { min: number; max: number } | null {
  let min = 0;
  let max = 0;
  for (const t of e.terms) {
    let lo: number;
    let hi: number;
    if (t.kind === "stat" || (t.kind === "dice" && t.countStat !== undefined))
      return null;
    if (t.kind === "number") lo = hi = t.value;
    else if (t.pool !== undefined) {
      lo = 0;
      hi = t.spec.count * (t.spec.explode ? MAX_EXPLOSIONS + 1 : 1);
    } else ({ min: lo, max: hi } = faceRange(t.spec));
    if (t.sign === 1) {
      min += lo;
      max += hi;
    } else {
      min -= hi;
      max -= lo;
    }
  }
  return { min, max };
}
