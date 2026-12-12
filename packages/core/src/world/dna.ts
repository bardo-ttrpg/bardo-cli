import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { elementAt } from "../guards.ts";

export interface WorldDna {
  readonly seed: string;
  readonly generators: Readonly<Record<string, number>>;
  readonly constraints: Readonly<Record<string, string | number | boolean>>;
}

const digest = (parts: readonly unknown[]) =>
  sha256(utf8ToBytes(JSON.stringify(parts)));

export const entityId = (
  dna: WorldDna,
  module: string,
  path: readonly string[],
) =>
  `${module}_${bytesToHex(digest(["id", dna.seed, module, path])).slice(0, 20)}`;

export function subSeed(
  dna: WorldDna,
  module: string,
  path: readonly string[],
): number {
  const version = Object.hasOwn(dna.generators, module)
    ? dna.generators[module]
    : undefined;
  if (version === undefined) throw new Error(`Unknown generator: ${module}`);
  const bytes = digest(["seed", dna.seed, module, version, path]);
  return new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, false);
}

/** A seeded generator for world generation (not the dice Rng, which is secure). */
export interface SeedRng {
  next(): number;
  int(maxExclusive: number): number;
  pick<T>(items: readonly T[]): T;
}

export function rngFrom(seed: number): SeedRng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(max) {
      if (!Number.isSafeInteger(max) || max < 1)
        throw new Error("int() needs a positive integer");
      return Math.floor(next() * max);
    },
    pick(items) {
      if (items.length === 0) throw new Error("pick() needs items");
      return elementAt(items, Math.floor(next() * items.length));
    },
  };
}

/** An integer from `min` to `max`, both included. */
export const intBetween = (
  rng: Pick<SeedRng, "int">,
  min: number,
  max: number,
): number => min + rng.int(max - min + 1);

export interface Materialized<R> {
  readonly id: string;
  readonly record: R;
  readonly source: "committed" | "generated";
  readonly generatorVersion: number | null;
}

export function materialize<R>(
  dna: WorldDna,
  committed: Readonly<Record<string, R>>,
  module: string,
  path: readonly string[],
  generate: (rng: SeedRng) => R,
): Materialized<R> {
  const id = entityId(dna, module, path);
  const stored = committed[id];
  if (Object.hasOwn(committed, id) && stored !== undefined)
    return {
      id,
      record: stored,
      source: "committed",
      generatorVersion: null,
    };
  return {
    id,
    record: generate(rngFrom(subSeed(dna, module, path))),
    source: "generated",
    generatorVersion: dna.generators[module] ?? null,
  };
}
