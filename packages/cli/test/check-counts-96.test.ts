// Issue #96: check's party event count counted GM-only events, telling a player hidden ones
// happened. A GM-only roll between two records must not raise the party's event count.

import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

const played = async (...records: string[]) => {
  const dir = copyExample();
  made.push(dir);
  for (const r of records)
    expect((await bardoIn(dir, "record", r)).code).toBe(0);
  return dir;
};

const countsOf = (json: unknown) =>
  (json as { data?: { counts?: Record<string, number> } } | null)?.data
    ?.counts ?? null;

describe("check counts only what the party perceives (issue #96)", () => {
  it(
    "a GM-only roll between the records does not raise the party's event count",
    async () => {
      // campaign A: the two records, nothing hidden between them
      const a = await played("Oda checks the mule.", "Pell counts coins.");
      // campaign B: the same, with a GM-only roll the party never learns of between them
      const b = await played("Oda checks the mule.");
      expect(
        (await bardoIn(b, "roll", "1d20", "--gm", "--reason", "ambush")).code,
      ).toBe(0);
      expect((await bardoIn(b, "record", "Pell counts coins.")).code).toBe(0);
      const ca = countsOf((await bardoIn(a, "check", "--json")).json);
      const cb = countsOf((await bardoIn(b, "check", "--json")).json);
      expect(ca).not.toBeNull();
      expect(cb).not.toBeNull();
      // the party's event count is the same in both: the hidden roll is no part of it
      expect(cb?.events).toBe(ca?.events);
      // and the party's whole count is the same in both
      expect(cb).toEqual(ca);
      // the GM sees every event: its count is greater than the party's
      const gm = countsOf((await bardoIn(b, "check", "--json", "--gm")).json);
      expect(gm).not.toBeNull();
      expect(gm?.events).toBeGreaterThan(cb?.events ?? 0);
    },
    30_000 * SLOW,
  );
});
