// `undo` is a GM command: it needs --gm. Without it, one fixed refusal, whatever the log holds,
// so no view of the command depends on what the latest event was.
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";
import { bardoBin, bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const example = () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  return dir;
};

type Op =
  | "record"
  | "hidden thread"
  | "hidden roll"
  | "undo --gm"
  | "hand edit"
  | "pending journal"
  | "torn line";

const apply = async (dir: string, op: Op) => {
  switch (op) {
    case "record":
      return bardoIn(dir, "record", "The lamp gutters.");
    case "hidden thread":
      return bardoIn(dir, "thread", "add", "The smugglers return.", "--gm");
    case "hidden roll":
      return bardoIn(dir, "roll", "1d6", "--gm", "--reason", "an ambush");
    case "undo --gm":
      return bardoIn(dir, "undo", "--gm");
    case "hand edit":
      return appendFileSync(join(dir, "npcs/hollis.md"), "\nA hand note.\n");
    case "pending journal":
      return writeFileSync(join(dir, ".bardo/pending.json"), "{ not json\n");
    case "torn line":
      return appendFileSync(join(dir, ".bardo/events.jsonl"), '{"v":1,"seq"');
  }
};

const OPS: readonly Op[] = [
  "record",
  "hidden thread",
  "hidden roll",
  "undo --gm",
  "hand edit",
  "pending journal",
  "torn line",
];

const logOf = (dir: string) => {
  const file = join(dir, ".bardo/events.jsonl");
  return existsSync(file) ? readFileSync(file, "utf8") : null;
};

const bare = async (dir: string) => {
  const t = await bardoIn(dir, "undo");
  const j = await bardoIn(dir, "undo", "--json");
  const g = bardoBin(dir, ["undo", "--gm-reply"]);
  const gj = bardoBin(dir, ["undo", "--gm-reply", "--json"]);
  return [t, j, g, gj].map((r) => [r.code, r.stdout, r.stderr]);
};

describe("undo without --gm", () => {
  it("refuses with a fixed reply that names bardo undo --gm", async () => {
    const dir = example();
    const [text, json] = await bare(dir);
    expect(text?.[0]).not.toBe(0);
    expect(`${text?.[1]}${text?.[2]}`).toContain("bardo undo --gm");
    expect(`${json?.[1]}${json?.[2]}`).toContain("bardo undo --gm");
  });

  it("answers the old --gm-reply flag with a pointer to bardo undo --gm", async () => {
    const [, , old, oldJson] = await bare(example());
    for (const r of [old, oldJson]) {
      expect(r?.[0]).not.toBe(0);
      expect(`${r?.[1]}${r?.[2]}`).toContain("bardo undo --gm");
    }
  });

  it(
    "replies alike, exit code and bytes, whatever the log holds",
    async () => {
      const baseline = await bare(example());
      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.constantFrom(...OPS), { maxLength: 4 }),
          async (ops) => {
            const dir = example();
            for (const op of ops) await apply(dir, op);
            const log = logOf(dir);
            expect(await bare(dir), ops.join(", ")).toEqual(baseline);
            expect(logOf(dir)).toBe(log);
          },
        ),
        { numRuns: 15 },
      );
    },
    120_000 * SLOW,
  );

  it("leaves the latest event standing, hidden or not", async () => {
    for (const op of ["record", "hidden thread"] as const) {
      const dir = example();
      await apply(dir, op);
      const log = logOf(dir);
      await bardoIn(dir, "undo");
      expect(logOf(dir)).toBe(log);
    }
  });
});

describe("undo --gm", () => {
  it("undoes the latest event with its full reply, hidden or not", async () => {
    for (const op of ["record", "hidden thread"] as const) {
      const dir = example();
      await apply(dir, op);
      const r = await bardoIn(dir, "undo", "--gm");
      expect(r.code, r.stdout + r.stderr).toBe(0);
      expect(r.stdout).toContain("GM VIEW");
      expect(r.stdout).toContain("Undid event");
    }
  });
});
