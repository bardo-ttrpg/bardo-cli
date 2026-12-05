// stateEditedAt (review m10-fixes-5 P3-2): the undo images' chain of states shows where
// .bardo/state.json changed outside Bardo, even after a later command carried the edit on.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { stateEditedAt, type UndoBlob } from "../src/commands/undo.ts";
import type { EventLine } from "../src/log/events.ts";
import {
  defaultEngine,
  type EngineState,
  engineFields,
  engineHash,
} from "../src/state.ts";

const at = (clock: number): EngineState => ({ ...defaultEngine, clock });
const event = (
  seq: number,
  undoes: number | null = null,
  undoable = undoes === null,
): EventLine => ({
  v: 1,
  seq,
  id: `ev-${seq}`,
  ts: "",
  minute: 0,
  command: undoes === null ? "time" : "undo",
  summary: "",
  data: {},
  files: [],
  rolls: [],
  undoes,
  undoable,
});
const image = (seq: number, from: EngineState, to: EngineState): UndoBlob => ({
  v: 1,
  seq,
  files: [],
  state: { before: engineFields(from), after: engineHash(to) },
});

describe("stateEditedAt", () => {
  it("a clean chain, with an undo, an event that changes no state and one undo cannot take back", () => {
    const events = [
      event(1),
      event(2),
      event(3),
      event(4, 3),
      event(5, null, false),
    ];
    const blobs = new Map<number, UndoBlob>([
      [1, image(1, at(0), at(10))],
      [2, { v: 1, seq: 2, files: [] }],
      [3, image(3, at(10), at(30))],
    ]);
    const blob = (s: number) => blobs.get(s) ?? null;
    expect(stateEditedAt(events, blob, at(10))).toBeNull();
    expect(stateEditedAt(events, blob, at(11))).toEqual({ before: null });
  });
  it("an edit a later command carried on: before that command", () => {
    const events = [event(1), event(2)];
    const blobs = new Map([
      [1, image(1, at(0), at(10))],
      // the hand edit set the clock to 99 before event 2 ran
      [2, image(2, at(99), at(100))],
    ]);
    expect(stateEditedAt(events, (s) => blobs.get(s) ?? null, at(100))).toEqual(
      { before: 2 },
    );
  });
  it("an image no longer kept says nothing of what came before it", () => {
    const events = [event(1), event(2), event(3)];
    const blobs = new Map([
      [1, image(1, at(0), at(10))],
      [3, image(3, at(50), at(60))],
    ]);
    expect(
      stateEditedAt(events, (s) => blobs.get(s) ?? null, at(60)),
    ).toBeNull();
  });
  it("a chain Bardo wrote, events and undos in any order, is never an edit (property)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(fc.integer({ min: 1, max: 50 }), fc.constant(0)), {
          maxLength: 30,
        }),
        (steps) => {
          // 0 is an undo of the latest event not undone; n moves the clock n minutes
          const events: EventLine[] = [];
          const blobs = new Map<number, UndoBlob>();
          const stack: { seq: number; before: EngineState }[] = [];
          let engine = at(0);
          for (const [i, n] of steps.entries()) {
            const seq = i + 1;
            const top = stack.pop();
            if (n === 0 && top) {
              events.push(event(seq, top.seq));
              engine = top.before;
              continue;
            }
            if (top) stack.push(top);
            const next = at(engine.clock + n);
            blobs.set(seq, image(seq, engine, next));
            stack.push({ seq, before: engine });
            events.push(event(seq));
            engine = next;
          }
          const blob = (s: number) => blobs.get(s) ?? null;
          expect(stateEditedAt(events, blob, engine)).toBeNull();
          if (blobs.size)
            expect(
              stateEditedAt(events, blob, at(engine.clock + 1)),
            ).not.toBeNull();
        },
      ),
      { numRuns: 300 },
    );
  });
});

// PR #103 review: an undo image changed by hand made check say state.json was edited, though it
// was not. An image that does not match its event (imageMatches) is not taken for the state's
// history; the log's own state hashes are, where the event has them (issue #73).
describe("stateEditedAt and the log's state hashes", () => {
  const logged = (seq: number, from: EngineState, to: EngineState) => ({
    ...event(seq),
    state: { before: engineHash(from), after: engineHash(to) },
  });
  it("an image whose state was changed by hand is not an edit of state.json", () => {
    const events = [logged(1, at(0), at(10)), logged(2, at(10), at(20))];
    const blobs = new Map([
      [1, image(1, at(0), at(10))],
      [2, image(2, at(610), at(20))],
    ]);
    expect(
      stateEditedAt(events, (s) => blobs.get(s) ?? null, at(20)),
    ).toBeNull();
  });
  it("an old event's image whose files were changed by hand says nothing of the state", () => {
    const events = [event(1), event(2)];
    const blobs = new Map<number, UndoBlob>([
      [1, image(1, at(0), at(10))],
      [
        2,
        {
          ...image(2, at(610), at(20)),
          files: [{ path: "npcs/forged.md", before: null, after: null }],
        },
      ],
    ]);
    expect(
      stateEditedAt(events, (s) => blobs.get(s) ?? null, at(20)),
    ).toBeNull();
  });
  it("check --accept adopts the state as it stands", () => {
    // the clock was set from 10 to 17 by hand before event 2, which carried the edit on
    const events = [
      logged(1, at(0), at(10)),
      logged(2, at(17), at(17)),
      { ...logged(3, at(17), at(17)), command: "accept", undoable: false },
      logged(4, at(17), at(20)),
    ];
    expect(stateEditedAt(events.slice(0, 2), () => null, at(17))).toEqual({
      before: 2,
    });
    expect(stateEditedAt(events, () => null, at(20))).toBeNull();
    expect(stateEditedAt(events.slice(0, 1), () => null, at(17))).toEqual({
      before: null,
    });
  });
  it("the log's hashes show an edit with no image kept", () => {
    const none = () => null;
    const events = [logged(1, at(0), at(10)), logged(2, at(99), at(100))];
    expect(stateEditedAt(events, none, at(100))).toEqual({ before: 2 });
    expect(stateEditedAt(events.slice(0, 1), none, at(11))).toEqual({
      before: null,
    });
    expect(stateEditedAt(events.slice(0, 1), none, at(10))).toBeNull();
  });
});
