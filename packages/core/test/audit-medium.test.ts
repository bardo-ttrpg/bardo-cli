import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { rollView } from "../src/commands/roll.ts";
import { LOG_VERSION, parseDiceLine } from "../src/log/events.ts";
import { readAs, skeleton } from "../src/skeleton.ts";
import { readTables } from "../src/tables/rolling.ts";
import { parseTableFile } from "../src/tables/table.ts";
import { makeLens } from "../src/views/lens.ts";

describe("lunate sigma", () => {
  it("reads as c, in either case", () => {
    expect(skeleton("ϲat Ϲat")).toBe(skeleton("cat cat"));
    expect(readAs("Ϲat")).toBe(readAs("cat"));
  });
});

describe("an opposed roll with the GM's --reason", () => {
  const world = { config: defaultConfig("t"), entities: new Map(), claims: [] };
  const side = { who: null, expr: "2", total: 2, terms: [], reason: null };
  const roll = {
    who: "vask",
    vs: "hollis",
    reason: "secret",
    attacker: side,
    defender: side,
  } as unknown as Parameters<typeof rollView>[0];
  const reason = (kind: "party" | "gm") =>
    rollView(roll, makeLens({ kind }, world), undefined, undefined, undefined, {
      reason: true,
      modReason: false,
    }).reason;

  it("leaves it out of a player view only", () => {
    expect(reason("party")).toBeNull();
    expect(reason("gm")).toBe("secret");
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
