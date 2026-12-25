// Issue #73: the log records the hash of the state each event started from and left, so undo
// restores only the state the log vouches for, and refuses (BAD_UNDO) an image whose state was
// changed by hand. An event logged before Bardo recorded the hashes keeps the old behaviour.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decideUndo, type UndoBlob } from "../src/commands/undo.ts";
import { isRefusal } from "../src/errors.ts";
import type { EventLine } from "../src/log/events.ts";
import {
  defaultEngine,
  type EngineState,
  engineFields,
  engineHash,
  parseEngine,
} from "../src/state.ts";

const engineArb = fc.record({
  clock: fc.nat({ max: 100_000 }),
  supplied: fc.option(fc.nat({ max: 100_000 }), { nil: undefined }),
  shifts: fc.dictionary(
    fc.constantFrom("salt", "wool", "iron"),
    fc.constantFrom(-3, -2, -1, 1, 2, 3),
  ),
});
const engine = (e: {
  clock: number;
  supplied: number | undefined;
  shifts: Record<string, number>;
}): EngineState => ({
  ...defaultEngine,
  clock: e.clock,
  ...(e.supplied === undefined ? {} : { supplied: e.supplied }),
  shifts: e.shifts,
});
const event = (state?: EventLine["state"]): EventLine => ({
  v: 1,
  seq: 1,
  id: "ev-1",
  ts: "",
  minute: 0,
  command: "time",
  summary: "",
  data: {},
  files: [],
  rolls: [],
  undoes: null,
  undoable: true,
  ...(state ? { state } : {}),
});
const undo = (e: EventLine, blob: UndoBlob, now: EngineState) =>
  decideUndo(
    {
      events: [e],
      blob: () => blob,
      currentHash: () => null,
      shows: () => true,
    },
    {
      seq: 2,
      ts: "",
      today: "2026-12-05",
      secret: () => "",
      minute: now.clock,
      state: now,
    },
  );
const logged = (from: EngineState, to: EngineState) =>
  event({ before: engineHash(from), after: engineHash(to) });
const image = (from: EngineState, to: EngineState): UndoBlob => ({
  v: 1,
  seq: 1,
  files: [],
  state: { before: engineFields(from), after: engineHash(to) },
});
const codeOf = (r: ReturnType<typeof undo>) => (isRefusal(r) ? r.code : "OK");

describe("undo checks the image's state against the log (issue #73)", () => {
  it("restores the logged state, and refuses any other (property)", () => {
    fc.assert(
      fc.property(engineArb, engineArb, engineArb, (a, b, c) => {
        // a command starts from the state as read from state.json, as the store gives it
        const from = parseEngine(engineFields(engine(a)));
        if (from === null) throw new Error("unreadable");
        const [to, forged] = [engine(b), engine(c)];
        const e = logged(from, to);
        const r = undo(e, image(from, to), to);
        expect(codeOf(r)).toBe("OK");
        if (engineHash(from) !== engineHash(to))
          expect(!isRefusal(r) && r.state && engineHash(r.state)).toBe(
            engineHash(from),
          );
        fc.pre(engineHash(forged) !== engineHash(from));
        expect(codeOf(undo(e, image(forged, to), to))).toBe("BAD_UNDO");
      }),
      { numRuns: 300 },
    );
  });
  it("refuses an image whose after state is not the logged one, or whose state was taken out", () => {
    const [from, to] = [
      engine({ clock: 0, supplied: undefined, shifts: {} }),
      engine({ clock: 15, supplied: undefined, shifts: {} }),
    ];
    const e = logged(from, to);
    expect(codeOf(undo(e, image(from, from), to))).toBe("BAD_UNDO");
    expect(codeOf(undo(e, { v: 1, seq: 1, files: [] }, to))).toBe("BAD_UNDO");
    // an event that left the state as it was needs no state in its image
    expect(codeOf(undo(logged(to, to), { v: 1, seq: 1, files: [] }, to))).toBe(
      "OK",
    );
  });
  it("an event logged without the hashes restores its image's state, as before", () => {
    const [from, to, forged] = [0, 15, 600].map((clock) =>
      engine({ clock, supplied: undefined, shifts: {} }),
    ) as [EngineState, EngineState, EngineState];
    const r = undo(event(), image(forged, to), to);
    expect(codeOf(r)).toBe("OK");
    expect(!isRefusal(r) && r.state && engineHash(r.state)).toBe(
      engineHash(forged),
    );
    expect(codeOf(undo(event(), image(from, to), to))).toBe("OK");
  });
});
