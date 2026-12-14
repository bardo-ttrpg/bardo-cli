import type { CampaignConfig } from "../src/campaign/config.ts";
import { sceneView } from "../src/commands/scene.ts";
import type { DiceSpec, RollResult } from "../src/dice/dice.ts";
import { parseExpr } from "../src/dice/expr.ts";
import { isRefusal } from "../src/errors.ts";
import type { Claim } from "../src/knowledge/knowledge.ts";
import { type FileWrite, isRemoval } from "../src/plan.ts";
import type { Rng } from "../src/rng.ts";
import type { Protected, ViewSpec } from "../src/views/lens.ts";
import { lensFor } from "../src/views/viewLens.ts";
import type { Entity } from "../src/world.ts";

/** The scene as `spec` sees it, through the lens lensFor builds; a refused view throws. */
export const sceneAs = (
  world: {
    readonly config: CampaignConfig;
    readonly entities: ReadonlyMap<string, Entity>;
    readonly claims: readonly Claim[];
    readonly retired?: readonly Protected[];
  },
  spec: ViewSpec,
) => {
  const lens = lensFor(spec, { retired: [], ...world });
  if (isRefusal(lens)) throw new Error(lens.message);
  return sceneView(world, lens);
};

/** The text a command writes to a file; a missing write or a deletion throws. */
export const written = (w: FileWrite | undefined): string => {
  if (w === undefined) throw new Error("no such write");
  if (isRemoval(w)) throw new Error(`${w.path} is deleted, not written`);
  return w.content;
};

/** A small deterministic Rng for property-style loops (not for play: the CLI uses crypto). */
export const lcgRng = (seed: number): Rng => {
  let s = seed >>> 0;
  return {
    int: (n) => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return Math.floor((s / 2 ** 32) * n);
    },
  };
};

/** A roll expression of one dice term and numbers, as the spec the commands roll: the numbers are its modifier. */
export const diceSpec = (notation: string): DiceSpec => {
  const r = parseExpr(notation);
  if (!r.ok) throw new Error(`${notation}: ${r.code}`);
  const dice = r.expr.terms.filter((t) => t.kind === "dice");
  const [term] = dice;
  if (dice.length !== 1 || term === undefined || term.pool !== undefined)
    throw new Error(`${notation}: not one plain dice term`);
  let modifier = 0;
  for (const t of r.expr.terms) {
    if (t.kind === "stat") throw new Error(`${notation}: names a stat`);
    if (t.kind === "number") modifier += t.sign * t.value;
  }
  return { ...term.spec, modifier };
};

/** The faces `r.kept` points at. */
export const keptFaces = (r: RollResult): number[] =>
  r.kept.map((i) => {
    const face = r.dice[i];
    if (face === undefined) throw new Error(`kept index ${i} is no die`);
    return face;
  });
