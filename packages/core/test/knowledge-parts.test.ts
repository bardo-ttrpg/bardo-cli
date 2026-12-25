// A holder's knowledge goes on in more files once one fills: no claim lost, moved or rewritten.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type Claim,
  KNOWLEDGE_PART_BYTES,
  MAX_CLAIMS_PER_HOLDER,
  MAX_KNOWLEDGE_FILE_BYTES,
  parseKnowledge,
  serializeKnowledge,
  splitKnowledge,
} from "../src/index.ts";
import { utf8Length } from "../src/text.ts";

const claim = (i: number, words: number): Claim => ({
  id: `k_${String(i).padStart(24, "0")}`,
  holder: "wren",
  about: { kind: "event", id: `ev-${i + 1}` },
  mode: "observed",
  aware: true,
  state: "active",
  asserts: `Thing ${i} is ${"x".repeat(words)}.`,
  source: { kind: "event", ref: `ev-${i + 1}` },
  sourceRevision: i + 1,
  at: i + 1,
  secret: false,
});
const claimsOf = (texts: readonly string[]) =>
  texts.flatMap((t) => {
    const k = parseKnowledge(t);
    expect(k.ok, JSON.stringify(k)).toBe(true);
    return k.ok ? k.claims : [];
  });
/** The parts after `all` is written over `disk`. */
const written = (disk: readonly string[], all: readonly Claim[]) => {
  const out = [...disk];
  for (const p of splitKnowledge("wren", serializeKnowledge("wren", all), disk))
    out[p.part - 1] = p.content;
  return out;
};

describe("splitKnowledge", () => {
  it("leaves a file that fits as it is", () => {
    const content = serializeKnowledge("wren", [claim(0, 10)]);
    expect(splitKnowledge("wren", content, [])).toEqual([{ part: 1, content }]);
  });

  it("loses nothing and moves nothing, however much is added", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            n: fc.integer({ min: 1, max: 150 }),
            words: fc.constantFrom(0, 200, 450),
            forget: fc.boolean(),
          }),
          { minLength: 1, maxLength: 8 },
        ),
        (batches) => {
          let disk: string[] = [];
          let all: Claim[] = [];
          for (const b of batches) {
            const home = disk.map((t) => claimsOf([t]).map((c) => c.id));
            if (b.forget && all.length)
              all = all.map((c, i) =>
                i % 7 === 0 ? { ...c, state: "forgotten" as const } : c,
              );
            all = [
              ...all,
              ...Array.from({ length: b.n }, (_, i) =>
                claim(all.length + i, b.words),
              ),
            ];
            disk = written(disk, all);
            expect(claimsOf(disk)).toHaveLength(all.length);
            expect(new Set(claimsOf(disk).map((c) => c.id)).size).toBe(
              all.length,
            );
            for (const [i, ids] of home.entries())
              expect(
                claimsOf([disk[i] ?? ""])
                  .map((c) => c.id)
                  .slice(0, ids.length),
              ).toEqual(ids);
            for (const t of disk) {
              expect(utf8Length(t)).toBeLessThanOrEqual(
                MAX_KNOWLEDGE_FILE_BYTES,
              );
              expect(claimsOf([t]).length).toBeLessThanOrEqual(
                MAX_CLAIMS_PER_HOLDER,
              );
            }
          }
        },
      ),
      { numRuns: 25 },
    );
  });

  it("starts a new part instead of growing a legacy full file", () => {
    const old = Array.from({ length: 400 }, (_, i) => claim(i, 0));
    const disk = [serializeKnowledge("wren", old)];
    expect(utf8Length(disk[0] ?? "")).toBeLessThan(KNOWLEDGE_PART_BYTES * 2);
    const out = splitKnowledge(
      "wren",
      serializeKnowledge("wren", [...old, claim(400, 0)]),
      disk,
    );
    expect(out.map((p) => p.part)).toEqual([2]);
  });
});
