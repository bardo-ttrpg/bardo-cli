// #96, step 4a: the ids a player's reply prints for events (`ev-N`) and rolls (`r-N`) are the
// view's own numbers, not the campaign's counter, which a hidden event or roll would move. The
// GM's replies keep the campaign's ids. No command takes a typed event or roll id, so no input
// maps back.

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

// A: a record, a roll Tamsin makes, a session. B: the same with hidden events and rolls before
// and between them (GM-only rolls, one undone, a far NPC's roll).
const twins = async () => {
  const play = async (hidden: boolean) => {
    const dir = copyExample();
    made.push(dir);
    if (hidden) {
      await ok(dir, "roll", "1d20", "--gm", "--reason", "ambush");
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
    await ok(dir, "record", "Oda checks the mule.");
    if (hidden) await ok(dir, "roll", "1d20", "--gm", "--reason", "again");
    await ok(dir, "roll", "1d20", "--who", "tamsin", "--reason", "first");
    if (hidden) await ok(dir, "roll", "1d20", "--gm", "--reason", "more");
    await ok(dir, "session", "start");
    await ok(dir, "roll", "1d6", "--who", "wren", "--reason", "later");
    return dir;
  };
  return [await play(false), await play(true)] as const;
};

// only `ts` differs between the two campaigns; the dice differ too, so a roll's values are
// masked by playing the same rolls through `--who` is not possible: totals and dice are masked
const whole = async (dir: string, ...args: string[]) => {
  const j = await bardoIn(dir, ...args, "--json");
  expect(j.json, args.join(" ")).not.toBeNull();
  const t = await bardoIn(dir, ...args);
  return {
    json: j.stdout.replace(/"ts":"[^"]*"/g, '"ts":""'),
    text: t.stdout,
  };
};
// the dice fall differently in the two games: their values are not under test, the ids are
const noDice = (s: string) =>
  s
    .replace(/"(?:total|value)":\d+/g, '"$1":0')
    .replace(/"dice":\[[^\]]*\]/g, '"dice":[]')
    .replace(/"kept":\[[^\]]*\]/g, '"kept":[]')
    .replace(/\[\d+\]/g, "[0]")
    .replace(/= \d+/g, "= 0");
const masked = (r: { json: string; text: string }) => ({
  json: noDice(r.json),
  text: noDice(r.text),
});

describe("a player's reply names events and rolls by the view's numbers (issue #96)", () => {
  it(
    "record, roll, history --rolls, session draft and check reply alike in both",
    async () => {
      const [a, b] = await twins();
      for (const args of [
        ["history", "--rolls"],
        ["history"],
        ["session", "draft"],
        ["check"],
        ["history", "--rolls", "--as", "wren"],
      ]) {
        expect(masked(await whole(b, ...args)), args.join(" ")).toEqual(
          masked(await whole(a, ...args)),
        );
      }
      for (const args of [
        ["record", "Oda lights a lamp."],
        ["roll", "1d6", "--who", "tamsin", "--reason", "first"],
        ["roll", "1d6", "--who", "tamsin", "--reason", "first"],
      ]) {
        const ra = masked(await whole(a, ...args));
        const rb = masked(await whole(b, ...args));
        expect(rb, args.join(" ")).toEqual(ra);
      }
    },
    120_000 * SLOW,
  );
  it(
    "a record's event id, and a roll's id, are the view's numbers",
    async () => {
      const [, b] = await twins();
      const rec = JSON.parse(
        (await bardoIn(b, "record", "Pell counts coins.", "--json")).stdout,
      ) as { data: { event: string } };
      // Oda's record, the "first" roll, the session start and the "later" roll came before it
      expect(rec.data.event).toBe("ev-5");
      const roll = JSON.parse(
        (
          await bardoIn(
            b,
            "roll",
            "1d6",
            "--who",
            "tamsin",
            "--reason",
            "next",
            "--json",
          )
        ).stdout,
      ) as { data: { id: string } };
      expect(roll.data.id).toBe("r-3");
    },
    120_000 * SLOW,
  );
  it(
    "the GM keeps the campaign's ids",
    async () => {
      const [, b] = await twins();
      const rec = JSON.parse(
        (
          await bardoIn(
            b,
            "record",
            "Pell counts coins.",
            "--gm-reply",
            "--json",
          )
        ).stdout,
      ) as { data: { event: string } };
      const seq = Number(rec.data.event.slice(3));
      expect(seq).toBeGreaterThan(4);
      const rolls = JSON.parse(
        (await bardoIn(b, "history", "--rolls", "--gm", "--json")).stdout,
      ) as { data: { rolls: { id: string }[] } };
      const gm = rolls.data.rolls.map((r) => r.id);
      expect(gm).toContain("r-5");
      const party = JSON.parse(
        (await bardoIn(b, "history", "--rolls", "--json")).stdout,
      ) as { data: { rolls: { id: string }[] } };
      expect(party.data.rolls.map((r) => r.id)).toEqual(["r-1", "r-2"]);
    },
    120_000 * SLOW,
  );
  // real rolls r-1, r-2 and r-3 exist in the campaign, so each look-alike below collides with one
  const lookalike = async () => {
    const dir = copyExample();
    made.push(dir);
    await ok(dir, "roll", "1d20", "--gm", "--reason", "ambush");
    await ok(dir, "roll", "1d20", "--who", "tamsin", "--reason", "a");
    await ok(dir, "roll", "1d20", "--who", "tamsin", "--reason", "b");
    return dir;
  };
  const both = async (dir: string, ...args: string[]) =>
    [
      await bardoIn(dir, ...args),
      await bardoIn(dir, ...args, "--json"),
    ] as const;
  const typed = "the gate marked r-2 opens ev-3 and r-1-2";
  it(
    "an entity id that looks like a roll id is left as typed, in text and --json",
    async () => {
      const dir = await lookalike();
      const text = await bardoIn(dir, "add", "thing", "Crate", "--id", "r-2");
      expect(text.stdout).toContain("Added thing r-2 (things/r-2.md)");
      const json = await bardoIn(
        dir,
        "add",
        "thing",
        "Sack",
        "--id",
        "r-3",
        "--json",
      );
      expect((json.json as unknown as { data: { id: string } }).data.id).toBe(
        "r-3",
      );
      // a later command that names it, and one that refuses its id
      for (const args of [
        ["thing", "r-2"],
        ["add", "thing", "Crate", "--id", "r-2"],
      ])
        for (const r of await both(dir, ...args)) {
          expect(r.stdout + r.stderr, args.join(" ")).toContain("r-2");
          expect(r.stdout + r.stderr, args.join(" ")).not.toMatch(/\br-0\b/);
        }
    },
    120_000 * SLOW,
  );
  it(
    "a record's text with r-2 and ev-3 is left as typed, in text and --json",
    async () => {
      const dir = await lookalike();
      const [, json] = await both(dir, "record", typed);
      expect(
        (json.json as unknown as { data: { text: string } }).data.text,
      ).toBe(typed);
      for (const r of await both(dir, "history")) {
        expect(r.stdout).toContain(typed);
        expect(r.stdout).not.toMatch(/\b(r|ev)-0\b/);
      }
    },
    120_000 * SLOW,
  );
  it(
    "a fact value r-1 is left as typed, in text and --json",
    async () => {
      const dir = await lookalike();
      const [text, json] = await both(dir, "set", "wren", "mark=r-1");
      expect(text.stdout).toContain('mark set to "r-1"');
      expect(json.stdout).not.toMatch(/\br-0\b/);
      const shown = await bardoIn(dir, "scene", "--json");
      expect(shown.stdout).not.toMatch(/\br-0\b/);
    },
    120_000 * SLOW,
  );
});
