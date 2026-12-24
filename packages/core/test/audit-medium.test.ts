import { describe, expect, it } from "vitest";
import { shownRoll } from "../src/commands/roll.ts";
import { readAs, skeleton } from "../src/skeleton.ts";
import { readTables } from "../src/tables/rolling.ts";
import { parseTableFile } from "../src/tables/table.ts";

describe("lunate sigma", () => {
  it("reads as c, in either case", () => {
    expect(skeleton("ϲat Ϲat")).toBe(skeleton("cat cat"));
    expect(readAs("Ϲat")).toBe(readAs("cat"));
  });
});

describe("a hand-edited roll", () => {
  it("shows without the terms that cannot be read", () => {
    const roll = { terms: [null, {}, { kind: "number", sign: 1, value: 2 }] };
    const lens = { kind: "gm" } as Parameters<typeof shownRoll>[0];
    expect(
      shownRoll(lens, roll as unknown as Parameters<typeof shownRoll>[1]).terms,
    ).toEqual([{ kind: "number", sign: 1, value: 2 }]);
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
