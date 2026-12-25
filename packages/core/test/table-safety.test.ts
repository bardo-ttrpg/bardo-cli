import { describe, expect, it } from "vitest";
import { MODULES } from "../src/modules/modules.ts";
import { sightLog } from "../src/sight/perceive.ts";
import { PARTY_VIEWER } from "../src/sight/sight.ts";
import { builtInQuestion } from "../src/story/sessionZero.ts";

describe("an old log's module switches", () => {
  it("are dropped from a sight log, with the undo of one", () => {
    const line = (
      seq: number,
      command: string,
      data = {},
      undoes: number | null = null,
    ) => ({
      seq,
      id: `ev-${seq}`,
      ts: "2026-01-01T00:00:00Z",
      minute: 0,
      command,
      data,
      undoes,
      summary: "x",
      sights: { of: ["a"], by: { [PARTY_VIEWER]: { line: "x" } } },
    });
    const log = [
      line(1, "module", { action: "off" }),
      line(2, "setup", { action: "answer", question: "modules" }),
      line(3, "undo", {}, 1),
      line(4, "record"),
      line(5, "setup", { action: "answer", question: "tone" }),
    ];
    // the stored sights are read, so no legacy perceiver is asked
    const seen = sightLog(log as never, PARTY_VIEWER, ["a"], {
      sight: () => null,
    } as never);
    expect(seen.map((e) => e.seq)).toEqual([4, 5]);
  });
});

describe("the modules question", () => {
  it("names every module", () => {
    const ask = builtInQuestion("modules")?.ask ?? "";
    for (const m of MODULES) expect(ask).toContain(m.name);
  });
});
