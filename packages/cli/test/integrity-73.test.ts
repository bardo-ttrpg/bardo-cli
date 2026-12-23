// Issue #73 (integrity audit): a missing state.json reset the game state, a hand-edited undo
// image was written back as Bardo's own, and check did not notice deleted events.
import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as fc from "fast-check";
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
    const r = await bardoIn(dir, "undo", "--gm", "--json");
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
    // a player's check names no event number: the campaign's is not the view's (#96)
    expect(data?.warnings).toContainEqual(
      expect.objectContaining({
        code: "EVENTS_MISSING",
        message: expect.stringContaining("An event is not in the event log"),
      }),
    );
    const gm = await bardoIn(dir, "check", "--gm", "--json");
    expect(
      (gm.json as unknown as { data: { warnings: { message: string }[] } }).data
        .warnings,
    ).toContainEqual(
      expect.objectContaining({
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
  // the GM's check names the image's path, with its event number; the party's names none (#96)
  const warnings = async (dir: string) => {
    const r = await bardoIn(dir, "check", "--gm", "--json");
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
    const r = await bardoIn(dir, "undo", "--gm", "--json");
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
    expect((await bardoIn(dir, "undo", "--gm")).code).toBe(0);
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

// Issue #73, from the PR #83 review: check --fix wrote the kept log and the archive from decoded
// text, so invalid UTF-8 elsewhere in the log came back as U+FFFD, and so did a fragment cut
// inside a character. It repairs by byte offset now.
describe("check --fix keeps the log's bytes (issue #73)", () => {
  const events = (dir: string) => join(dir, ".bardo/events.jsonl");
  // the log without the repair's own event, its last line
  const kept = (dir: string) => {
    const now = readFileSync(events(dir));
    const end = now.lastIndexOf(0x0a, now.length - 2) + 1;
    expect(JSON.parse(now.subarray(end).toString()).command).toBe("repair");
    return now.subarray(0, end);
  };
  const damaged = (dir: string) => {
    const [name] = readdirSync(join(dir, ".bardo/damaged"));
    return readFileSync(join(dir, ".bardo/damaged", name ?? ""));
  };
  // a log whose line 2 holds a byte that is not UTF-8, and whose last line ends in "é"s
  const invalidThenAccents = async () => {
    const dir = await played(
      "One.",
      "Two.",
      "Three.",
      `Wren ${"é".repeat(30)}`,
    );
    const bytes = readFileSync(events(dir));
    const two = bytes.indexOf("Two.");
    bytes[two] = 0xff;
    writeFileSync(events(dir), bytes);
    const last = bytes.lastIndexOf(0x0a, bytes.length - 2) + 1;
    // the cut falls between the two bytes of an "é"
    const cut = bytes.indexOf(Buffer.from("é"), last) + 21;
    return { dir, bytes, last, cut };
  };
  it("keeps the other lines' bytes and archives a fragment cut inside a character as it was", async () => {
    const { dir, bytes, last, cut } = await invalidThenAccents();
    writeFileSync(events(dir), bytes.subarray(0, cut));
    const r = await bardoIn(dir, "check", "--fix", "--gm", "--json");
    expect(r.json).toMatchObject({
      ok: true,
      data: { repaired: [{ line: 4 }] },
    });
    expect(kept(dir).equals(bytes.subarray(0, last))).toBe(true);
    expect(damaged(dir).equals(bytes.subarray(last, cut))).toBe(true);
  });
  it("keeps the bytes when it removes a fragment followed by a complete copy of its line", async () => {
    const { dir, bytes, last, cut } = await invalidThenAccents();
    const fragment = Buffer.concat([
      bytes.subarray(last, cut),
      Buffer.from("\n"),
    ]);
    writeFileSync(
      events(dir),
      Buffer.concat([bytes.subarray(0, last), fragment, bytes.subarray(last)]),
    );
    const r = await bardoIn(dir, "check", "--fix", "--gm", "--json");
    expect(r.json).toMatchObject({
      ok: true,
      data: { repaired: [{ line: 4 }] },
    });
    expect(kept(dir).equals(bytes)).toBe(true);
    expect(damaged(dir).equals(fragment)).toBe(true);
  });
  it(
    "keeps every other byte and archives exactly the cut-off bytes, wherever the cut falls",
    async () => {
      const base = await played("One.", "Two.", `Wren ${"é✓".repeat(12)} end.`);
      const bytes = readFileSync(events(base));
      const last = bytes.lastIndexOf(0x0a, bytes.length - 2) + 1;
      // bytes inside earlier lines' recorded text, where a byte that is not UTF-8 leaves the line JSON
      const inText = ["One.", "Two."].flatMap((t) =>
        [0, 1, 2].map((k) => bytes.indexOf(t) + k),
      );
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...inText),
          // a cut that leaves a fragment of the last line: neither none of it nor all but its newline
          fc.integer({ min: last + 1, max: bytes.length - 2 }),
          async (bad, cut) => {
            const dir = join(mkdtempSync(join(tmpdir(), "bardo-cut-")), "c");
            made.push(dir);
            cpSync(base, dir, { recursive: true });
            const log = Buffer.from(bytes);
            log[bad] = 0xff;
            writeFileSync(events(dir), log.subarray(0, cut));
            const r = await bardoIn(dir, "check", "--fix", "--gm", "--json");
            expect(r.json).toMatchObject({ ok: true });
            expect(kept(dir).equals(log.subarray(0, last))).toBe(true);
            expect(damaged(dir).equals(log.subarray(last, cut))).toBe(true);
          },
        ),
        { numRuns: 12 },
      );
    },
    120_000 * SLOW,
  );
});
