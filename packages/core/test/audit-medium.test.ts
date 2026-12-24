import { describe, expect, it } from "vitest";
import { LOG_VERSION, parseDiceLine } from "../src/log/events.ts";
import { readAs, skeleton } from "../src/skeleton.ts";
import { readTables } from "../src/tables/rolling.ts";
import { parseTableFile } from "../src/tables/table.ts";

describe("lunate sigma", () => {
  it("reads as c, in either case", () => {
    expect(skeleton("ϲat Ϲat")).toBe(skeleton("cat cat"));
    expect(readAs("Ϲat")).toBe(readAs("cat"));
  });
});

describe("a hand-edited dice line", () => {
  it("is read without the terms that cannot be read", () => {
    const line = JSON.stringify({
      v: LOG_VERSION,
      type: "roll",
      id: "r1",
      minute: 0,
      who: null,
      reason: null,
      check: null,
      seq: 1,
      ts: "2026-01-01T00:00:00.000Z",
      expr: "2",
      total: 2,
      terms: [null, {}, { kind: "number", sign: 1, value: 2 }],
    });
    const read = parseDiceLine(line);
    expect(read !== null && "terms" in read ? read.terms : null).toEqual([
      { kind: "number", sign: 1, value: 2 },
    ]);
  });
});

describe("a table the log made with --gm", () => {
  it("reads as GM-only when its file no longer says so", () => {
    const text = [
      "---",
      "bardo: table",
      "id: plot",
      "name: Plot",
      "dice: d2",
      "---",
      "",
      "- 1: x",
      "- 2: y",
      "",
    ].join(String.fromCharCode(10));
    const tables = readTables(
      new Map([
        ["plot", { text, parse: parseTableFile(text), gmLogged: true }],
      ]),
    );
    expect(tables.get("plot")?.gm).toBe(true);
  });
});
