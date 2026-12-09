// #96: a player's `--json` reply carries `revision`, the count of events the view saw a line of,
// so no hidden event (a GM-only roll, one undone, a far NPC's roll) moves it. The GM's replies
// keep the campaign's count.

import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

const ok = async (dir: string, ...args: string[]) =>
  expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);

// A: record, record. B: the same with hidden events between them (a GM-only roll, a hidden
// event then its undo, a far NPC's roll).
const twins = async () => {
  const play = async (hidden: boolean) => {
    const dir = copyExample();
    made.push(dir);
    await ok(dir, "record", "Oda checks the mule.");
    if (hidden) {
      await ok(dir, "roll", "1d20", "--gm", "--reason", "ambush");
      await ok(dir, "roll", "1d20", "--gm", "--reason", "again");
      await ok(dir, "undo");
      await ok(
        dir,
        "add",
        "npc",
        "Ghost",
        "--id",
        "g1",
        "--at",
        "ford",
        "--shown-as",
        "a pale shape",
      );
      await ok(dir, "roll", "1d20", "--who", "g1", "--reason", "far");
    }
    await ok(dir, "record", "Pell counts coins.");
    return dir;
  };
  return [await play(false), await play(true)] as const;
};

const reply = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args, "--json");
  expect(r.json, args.join(" ")).not.toBeNull();
  // the two campaigns are played at different moments, and ids made from the campaign's own
  // counter are step 4 of #96 (ids): `ev-N`, `k_` and `clN` ids are masked, so only `revision`
  // and the rest of the reply are under test here
  return r.stdout
    .replace(/"ts":"[^"]*"/g, '"ts":""')
    .replace(/\bev-\d+\b/g, "ev-N")
    .replace(/\bk_[0-9a-f]+\b/g, "k_ID");
};
const revisionOf = (stdout: string) =>
  (JSON.parse(stdout) as { revision: number }).revision;

describe("a player's revision is the view's own count (issue #96)", () => {
  it(
    "a party record, and the reads time, scene and history, reply alike in both",
    async () => {
      const [a, b] = await twins();
      for (const args of [
        ["record", "Oda lights a lamp."],
        ["time"],
        ["scene"],
        ["history"],
      ]) {
        const ra = await reply(a, ...args);
        const rb = await reply(b, ...args);
        expect(rb, args.join(" ")).toEqual(ra);
      }
      // three records in the view, whatever was hidden
      expect(revisionOf(await reply(b, "time"))).toBe(3);
    },
    120_000 * SLOW,
  );
  it(
    "undo, and a character's view (--as, --for), reply alike in both",
    async () => {
      const [a, b] = await twins();
      for (const args of [
        ["history", "--as", "wren"],
        ["scene", "--as", "wren"],
        ["brief", "--for", "wren"],
        ["time"],
        ["undo"],
        ["history"],
      ]) {
        const ra = await reply(a, ...args);
        const rb = await reply(b, ...args);
        expect(rb, args.join(" ")).toEqual(ra);
      }
    },
    120_000 * SLOW,
  );
  it(
    "a --for that is a duration (condition --for 10m) counts the party's view, not a character's",
    async () => {
      const [, b] = await twins();
      const added = revisionOf(
        await reply(b, "condition", "wren", "add", "tired", "--for", "10m"),
      );
      expect(added).toBeGreaterThan(0);
      expect(added).toBe(revisionOf(await reply(b, "history")));
      // a command that takes --gm-reply, run without it, is a player's reply too
      const set = revisionOf(await reply(b, "set", "wren", "mood=calm"));
      expect(set).toBe(revisionOf(await reply(b, "history")));
    },
    120_000 * SLOW,
  );
  it(
    "the GM's replies keep the campaign's count",
    async () => {
      const [a, b] = await twins();
      const gm = revisionOf(await reply(b, "history", "--gm"));
      expect(gm).toBeGreaterThan(revisionOf(await reply(b, "history")));
      expect(gm).toBeGreaterThan(revisionOf(await reply(a, "history", "--gm")));
      const hidden = JSON.parse(
        await reply(b, "roll", "1d20", "--gm", "--reason", "more"),
      ) as { revision: number };
      expect(hidden.revision).toBe(gm + 1);
    },
    120_000 * SLOW,
  );
  it(
    "a character's reply counts only what that character saw, not what another party member did",
    async () => {
      const play = async (tamsinRolls: boolean) => {
        const dir = copyExample();
        made.push(dir);
        await ok(dir, "record", "Oda checks the mule.");
        await ok(dir, "move", "wren", "--to", "square");
        // only Tamsin, at the inn, sees this roll: Wren, at the square, does not
        if (tamsinRolls)
          await ok(dir, "roll", "1d6", "--who", "tamsin", "--reason", "dice");
        return dir;
      };
      const t0 = await play(false);
      const t1 = await play(true);
      for (const args of [
        ["history", "--as", "wren"],
        ["scene", "--as", "wren"],
        ["brief", "--for", "wren"],
      ]) {
        const r0 = await reply(t0, ...args);
        const r1 = await reply(t1, ...args);
        expect(r1, args.join(" ")).toEqual(r0);
      }
    },
    120_000 * SLOW,
  );
  // step 4 of #96: a record's reply names its event by the campaign's id (ev-3, ev-8), which
  // moves with a hidden event. This test passes (it.fails) until step 4 fixes that, then flips.
  it.fails(
    "a record's event id is the same in both",
    async () => {
      const [a, b] = await twins();
      const event = async (dir: string) =>
        (
          JSON.parse(
            (await bardoIn(dir, "record", "Oda lights a lamp.", "--json"))
              .stdout,
          ) as { data: { event: string } }
        ).data.event;
      expect(await event(b)).toEqual(await event(a));
    },
    120_000 * SLOW,
  );
});
