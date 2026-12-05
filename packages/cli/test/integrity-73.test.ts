// Issue #73 (integrity audit): a missing state.json reset the game state, a hand-edited undo
// image was written back as Bardo's own, and check did not notice deleted events.
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});
const played = async (...records: string[]) => {
  const dir = copyExample();
  made.push(dir);
  for (const r of records)
    expect((await bardoIn(dir, "record", r)).code, r).toBe(0);
  return dir;
};
const eventLines = (dir: string) =>
  readFileSync(join(dir, ".bardo/events.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean);

describe("integrity (issue #73)", () => {
  it("refuses, never resets, when state.json is missing but the log holds events", async () => {
    const dir = await played("Wren waits.");
    const before = eventLines(dir).length;
    rmSync(join(dir, ".bardo/state.json"));
    const r = await bardoIn(dir, "record", "Wren waits again.", "--json");
    expect(r.code).toBe(4);
    expect(r.json).toMatchObject({
      ok: false,
      error: { code: "BAD_CAMPAIGN" },
    });
    // the way forward: Bardo cannot rebuild it, since the undo images keep only a hash of the
    // state each event left (the owner's decision on #73)
    expect(r.json).toMatchObject({
      error: {
        hint: expect.stringMatching(/version control.*only a hash/),
      },
    });
    expect(eventLines(dir)).toHaveLength(before);
  });
  it("refuses to restore an undo image that does not match what the log recorded", async () => {
    const dir = await played();
    expect((await bardoIn(dir, "set", "wren", "mood=wary")).code).toBe(0);
    const undo = join(dir, ".bardo/undo");
    const image = join(
      undo,
      readdirSync(undo).sort(
        (a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10),
      )[readdirSync(undo).length - 1] ?? "",
    );
    const wren = join(dir, "characters/wren.md");
    const now = readFileSync(wren, "utf8");
    writeFileSync(
      image,
      readFileSync(image, "utf8").replace("A wiry scout", "A forged scout"),
    );
    const r = await bardoIn(dir, "undo", "--json");
    expect(r.json).toMatchObject({
      ok: false,
      error: { code: "BAD_UNDO" },
    });
    expect(readFileSync(wren, "utf8")).toBe(now);
  });
  it("check reports events deleted from the log", async () => {
    const dir = await played("One.", "Two.", "Three.", "Four.");
    const all = eventLines(dir);
    const gone = JSON.parse(all[1] ?? "{}").seq as number;
    writeFileSync(
      join(dir, ".bardo/events.jsonl"),
      `${[all[0], ...all.slice(2)].join("\n")}\n`,
    );
    const r = await bardoIn(dir, "check", "--json");
    const data = (
      r.json as {
        data?: {
          errors?: unknown[];
          warnings?: { code: string; message: string }[];
        };
      }
    )?.data;
    expect(data?.warnings).toContainEqual(
      expect.objectContaining({
        code: "EVENTS_MISSING",
        message: expect.stringContaining(
          `Event ${gone} is not in the event log`,
        ),
      }),
    );
    // a warning: check --accept still works, and the campaign does not get stuck (PR #82 review)
    expect(data?.errors).toEqual([]);
    expect((await bardoIn(dir, "check", "--accept")).code).toBe(0);
  });
});

// Issue #73, its game-state part: undo restored the state an undo image holds unchecked, since
// the log recorded no hash of the state; and check did not report a hand-edited image at all.
describe("undo images the log does not vouch for (issue #73)", () => {
  const imageOf = (dir: string) => {
    const seq = JSON.parse(eventLines(dir).at(-1) ?? "{}").seq as number;
    return { seq, path: join(dir, `.bardo/undo/${seq}.json`) };
  };
  const warnings = async (dir: string) => {
    const r = await bardoIn(dir, "check", "--json");
    return (
      (r.json as { data?: { warnings?: { code: string; path?: string }[] } })
        .data?.warnings ?? []
    );
  };
  const edited = async (dir: string) =>
    (await warnings(dir)).filter((w) => w.code === "UNDO_EDITED");
  it("refuses to restore a state the log did not record, and check reports the image, not state.json", async () => {
    const dir = await played();
    expect((await bardoIn(dir, "time", "advance", "15m")).code).toBe(0);
    expect((await bardoIn(dir, "time", "advance", "15m")).code).toBe(0);
    const { seq, path } = imageOf(dir);
    const image = JSON.parse(readFileSync(path, "utf8"));
    expect(image.state.before.clock).toBeTypeOf("number");
    image.state.before.clock += 600;
    writeFileSync(path, JSON.stringify(image));
    const state = readFileSync(join(dir, ".bardo/state.json"), "utf8");
    const r = await bardoIn(dir, "undo", "--json");
    expect(r.json).toMatchObject({
      ok: false,
      error: { code: "BAD_UNDO", hint: expect.stringContaining("bardo check") },
    });
    expect(readFileSync(join(dir, ".bardo/state.json"), "utf8")).toBe(state);
    // state.json was never touched: check must not send the agent to put it back (PR #103 review)
    const all = await warnings(dir);
    expect(all.filter((w) => w.code === "UNDO_EDITED")).toEqual([
      expect.objectContaining({ path: `.bardo/undo/${seq}.json` }),
    ]);
    expect(all.map((w) => w.code)).not.toContain("STATE_EDITED");
  });
  // PR #103 re-review: chained over the whole log, the logged hashes kept a STATE_EDITED forever
  const stateEdited = async (dir: string) => {
    expect((await bardoIn(dir, "time", "advance", "10m")).code).toBe(0);
    const file = join(dir, ".bardo/state.json");
    const st = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...st, clock: st.clock + 7 }));
    expect((await bardoIn(dir, "record", "Wren waits.")).code).toBe(0);
    const codes = async () => (await warnings(dir)).map((w) => w.code);
    expect(await warnings(dir)).toContainEqual(
      expect.objectContaining({
        code: "STATE_EDITED",
        // the way to keep the edit, not only to put it back (PR #103 re-review)
        message: expect.stringContaining("bardo check --accept"),
      }),
    );
    return codes;
  };
  it("STATE_EDITED drops once the edit is older than the events check reads", async () => {
    const dir = await played();
    const codes = await stateEdited(dir);
    for (let i = 0; i < 25; i++)
      expect((await bardoIn(dir, "record", `Beat ${i}.`)).code).toBe(0);
    expect(await codes()).not.toContain("STATE_EDITED");
  });
  it("check --accept clears STATE_EDITED", async () => {
    const dir = await played();
    const codes = await stateEdited(dir);
    expect((await bardoIn(dir, "check", "--accept")).code).toBe(0);
    expect(await codes()).not.toContain("STATE_EDITED");
  });
  it("check names no image of an event already undone, which undo no longer restores", async () => {
    const dir = await played("One.");
    expect((await bardoIn(dir, "set", "wren", "mood=wary")).code).toBe(0);
    const { path } = imageOf(dir);
    expect((await bardoIn(dir, "undo")).code).toBe(0);
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace("A wiry scout", "A forged scout"),
    );
    expect(await edited(dir)).toEqual([]);
  });
  it("check reports an image whose files were changed by hand, and only that one", async () => {
    const dir = await played("One.");
    expect((await bardoIn(dir, "set", "wren", "mood=wary")).code).toBe(0);
    expect(await edited(dir)).toEqual([]);
    const { seq, path } = imageOf(dir);
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace("A wiry scout", "A forged scout"),
    );
    expect(await edited(dir)).toEqual([
      expect.objectContaining({ path: `.bardo/undo/${seq}.json` }),
    ]);
  });
});
