// #96: a player view's history numbers the events it saw by itself, so a GM-only event between
// two it saw leaves no gap.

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

interface HistoryEntry {
  seq: number;
  id: string;
  command: string;
  summary: string;
}

// what a line of history shows, never its time (which differs between two campaigns)
const eventsOf = (json: unknown) =>
  (json as { data?: { events?: HistoryEntry[] } } | null)?.data?.events?.map(
    ({ seq, id, command, summary }) => ({ seq, id, command, summary }),
  ) ?? null;

// a roll's number and what it was, never its total (random) or its id (which still holds the
// campaign's number, a later step of #96)
const rollsOf = (json: unknown) =>
  (
    json as {
      data?: {
        rolls?: Array<{
          seq: number;
          who?: string;
          expr: string;
          reason?: string;
        }>;
      };
    } | null
  )?.data?.rolls?.map(({ seq, who, expr, reason }) => ({
    seq,
    who,
    expr,
    reason,
  })) ?? null;

describe("history numbers the events a player view saw (issue #96)", () => {
  it(
    "a GM-only roll between the records leaves no gap in the party's history",
    async () => {
      // campaign A: the two records, nothing hidden between them
      const a = await played("Oda checks the mule.", "Pell counts coins.");
      // campaign B: the same, with a GM-only roll the party never learns of between them
      const b = await played("Oda checks the mule.");
      expect(
        (await bardoIn(b, "roll", "1d20", "--gm", "--reason", "ambush")).code,
      ).toBe(0);
      expect((await bardoIn(b, "record", "Pell counts coins.")).code).toBe(0);
      const ea = eventsOf((await bardoIn(a, "history", "--json")).json);
      const eb = eventsOf((await bardoIn(b, "history", "--json")).json);
      expect(ea).not.toBeNull();
      expect(eb).not.toBeNull();
      // the party's events list is the same in both: the hidden roll is no part of it
      expect(eb).toEqual(ea);
      // and the text output is the same in both
      const ta = (await bardoIn(a, "history")).stdout;
      const tb = (await bardoIn(b, "history")).stdout;
      expect(tb).toEqual(ta);
      // the GM sees every event: its last event's seq is greater than the party's last
      const gm = eventsOf((await bardoIn(b, "history", "--json", "--gm")).json);
      expect(gm).not.toBeNull();
      const lastGm = gm?.[gm.length - 1]?.seq ?? 0;
      const lastParty = eb?.[eb.length - 1]?.seq ?? 0;
      expect(lastGm).toBeGreaterThan(lastParty);
    },
    30_000 * SLOW,
  );
  it(
    "an open GM roll, which the party sees as dice and no line, leaves no gap either",
    async () => {
      const a = await played("Oda checks the mule.", "Pell counts coins.");
      const b = await played("Oda checks the mule.");
      expect((await bardoIn(b, "roll", "1d6", "--reason", "open")).code).toBe(
        0,
      );
      expect((await bardoIn(b, "record", "Pell counts coins.")).code).toBe(0);
      const ea = eventsOf((await bardoIn(a, "history", "--json")).json);
      const eb = eventsOf((await bardoIn(b, "history", "--json")).json);
      expect(ea).not.toBeNull();
      expect(eb).toEqual(ea);
    },
    30_000 * SLOW,
  );
  it(
    "party rolls keep their own numbers, a hidden roll between them moving none",
    async () => {
      // campaign A: the two party rolls, nothing hidden between them
      const a = await played();
      expect(
        (await bardoIn(a, "roll", "1d6", "--who", "wren", "--reason", "first"))
          .code,
      ).toBe(0);
      expect(
        (await bardoIn(a, "roll", "1d6", "--who", "wren", "--reason", "second"))
          .code,
      ).toBe(0);
      // campaign B: the same two party rolls, with a GM-only roll between them
      const b = await played();
      expect(
        (await bardoIn(b, "roll", "1d6", "--who", "wren", "--reason", "first"))
          .code,
      ).toBe(0);
      expect(
        (await bardoIn(b, "roll", "1d20", "--gm", "--reason", "ambush")).code,
      ).toBe(0);
      expect(
        (await bardoIn(b, "roll", "1d6", "--who", "wren", "--reason", "second"))
          .code,
      ).toBe(0);
      const ra = rollsOf(
        (await bardoIn(a, "history", "--rolls", "--json")).json,
      );
      const rb = rollsOf(
        (await bardoIn(b, "history", "--rolls", "--json")).json,
      );
      expect(ra).not.toBeNull();
      expect(rb).not.toBeNull();
      // the party's rolls list is the same in both: the hidden roll is no part of it
      expect(rb).toEqual(ra);
    },
    30_000 * SLOW,
  );
});
