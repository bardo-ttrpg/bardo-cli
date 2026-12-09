// #96, step 4a: the ids a player's reply prints for events (`ev-N`) and rolls (`r-N`) are the
// view's own numbers, not the campaign's counter, which a hidden event or roll would move. The
// GM's replies keep the campaign's ids. No command takes a typed event or roll id, so no input
// maps back.

import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

// the dice are seeded, and re-seeded before each compared command, so the two campaigns roll the
// same dice for it whatever was rolled in each before
const dice = vi.hoisted(() => ({ n: 1 }));
vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:crypto")>();
  return {
    ...real,
    randomInt: (max: number) => {
      dice.n = (dice.n * 48271) % 2147483647;
      return dice.n % max;
    },
  };
});
beforeEach(() => {
  dice.n = 1;
});

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

const ok = async (dir: string, ...args: string[]) =>
  expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);
// a roll the party sees falls the same in both campaigns, whatever was rolled before it
const okSeeded = async (dir: string, ...args: string[]) => {
  dice.n = 3;
  await ok(dir, ...args);
};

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
    await okSeeded(dir, "roll", "1d20", "--who", "tamsin", "--reason", "first");
    if (hidden) await ok(dir, "roll", "1d20", "--gm", "--reason", "more");
    await ok(dir, "session", "start");
    await okSeeded(dir, "roll", "1d6", "--who", "wren", "--reason", "later");
    return dir;
  };
  return [await play(false), await play(true)] as const;
};

// only `ts` differs between the two campaigns, which are played at different moments
const whole = async (dir: string, ...args: string[]) => {
  dice.n = 7;
  const j = await bardoIn(dir, ...args, "--json");
  expect(j.json, args.join(" ")).not.toBeNull();
  dice.n = 7;
  const t = await bardoIn(dir, ...args);
  return {
    json: j.stdout.replace(/"ts":"[^"]*"/g, '"ts":""'),
    text: t.stdout,
  };
};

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
        expect(await whole(b, ...args), args.join(" ")).toEqual(
          await whole(a, ...args),
        );
      }
      for (const args of [
        ["record", "Oda lights a lamp."],
        ["roll", "1d6", "--who", "tamsin", "--reason", "first"],
        ["roll", "1d6", "--who", "tamsin", "--reason", "first"],
      ]) {
        const ra = await whole(a, ...args);
        const rb = await whole(b, ...args);
        expect(rb, args.join(" ")).toEqual(ra);
      }
    },
    120_000 * SLOW,
  );
  it(
    "table roll, oracle, a check with effects and an opposed check reply alike in both",
    async () => {
      const play = async (hidden: boolean) => {
        const dir = copyExample();
        made.push(dir);
        await ok(dir, "module", "on", "oracle");
        await ok(
          dir,
          "rules",
          "add",
          "strike",
          "--roll",
          "2d6",
          "--band",
          "7+:hit",
          "--band=-6:miss",
          "--tie",
          "stalemate",
          "--effect",
          "cost: self stamina -1",
          "--effect",
          "hit: target hp -1d6",
        );
        await ok(dir, "rules", "approve", "strike");
        await ok(dir, "rules", "approve", "struggle");
        await ok(dir, "counter", "wren", "stamina", "=9");
        await ok(
          dir,
          "table",
          "add",
          "road",
          "--name",
          "Road",
          "--dice",
          "2d6",
          "--entry",
          "2-12: a road of wolves",
        );
        if (hidden) {
          await ok(dir, "roll", "1d20", "--gm", "--reason", "ambush");
          await ok(dir, "roll", "1d20", "--gm", "--reason", "again");
          await ok(dir, "table", "roll", "road", "--gm", "--reason", "hidden");
        }
        return dir;
      };
      const a = await play(false);
      const b = await play(true);
      for (const args of [
        ["table", "roll", "road", "--who", "wren", "--reason", "t"],
        ["oracle", "Is it raining?", "--odds", "even"],
        [
          "roll",
          "--check",
          "strike",
          "--who",
          "wren",
          "--target",
          "hollis",
          "--reason",
          "e",
        ],
        [
          "roll",
          "--check",
          "struggle",
          "--who",
          "tamsin",
          "--vs",
          "hooded-pilgrim",
          "--reason",
          "o",
        ],
        ["roll", "1d6", "--who", "tamsin", "--reason", "o"],
        ["roll", "1d6", "--who", "tamsin", "--reason", "o"],
        ["history", "--rolls", "-n", "50"],
        ["history", "-n", "50"],
        ["session", "draft"],
        ["check"],
        ["undo"],
      ]) {
        const ra = await whole(a, ...args);
        const rb = await whole(b, ...args);
        expect(rb, args.join(" ")).toEqual(ra);
      }
    },
    120_000 * SLOW,
  );
  it(
    "a roll with no --who is numbered like any roll the view saw, and no warning reads r-0",
    async () => {
      const [a, b] = await twins();
      for (const dir of [a, b]) {
        const first = await bardoIn(dir, "roll", "1d6", "--reason", "weather");
        const second = await bardoIn(dir, "roll", "1d6", "--reason", "weather");
        // after "first" and "later" (r-1, r-2): its own are r-3 and r-4, in both
        expect(first.stdout).toMatch(/^r-3: GM rolls/);
        expect(second.stdout).toMatch(/^r-4: GM rolls/);
        expect(second.stdout).toContain("r-4 repeats r-3");
        expect(first.stdout + second.stdout).not.toMatch(/\br-0\b/);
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
  it(
    "facts, counters and conditions named like an id field keep their names and values, in every read",
    async () => {
      const dir = await lookalike();
      const names = [
        "roll",
        "rolls",
        "event",
        "voided",
        "rerollof",
        "pickroll",
        "oracleroll",
        "eventid",
      ];
      const facts: Record<string, string> = {};
      for (const [i, name] of names.entries()) {
        facts[name] = i % 2 === 0 ? "r-1" : "ev-1";
        await ok(dir, "set", "wren", `${name}=${facts[name]}`);
        await ok(dir, "counter", "wren", name, "=1");
        await ok(dir, "condition", "wren", "add", name);
      }
      // "id" is a header field, not a fact: the refusal names it as typed
      const refused = await bardoIn(dir, "set", "wren", "id=r-1");
      expect(refused.stdout + refused.stderr).not.toMatch(/\b(r|ev)-0\b/);
      for (const args of [
        ["scene", "--as", "wren"],
        ["scene"],
        ["brief", "--for", "wren"],
        ["brief"],
        ["search", "r-1"],
        ["history"],
      ])
        for (const r of await both(dir, ...args)) {
          const out = r.stdout + r.stderr;
          expect(out, args.join(" ")).not.toMatch(/\b(r|ev)-0\b/);
          if (args[0] === "scene" && args[1] === "--as" && r.json) {
            const sheet = (
              r.json as unknown as {
                data: {
                  sheet: {
                    facts: Record<string, unknown>;
                    counters: Record<string, number>;
                    conditions: string[];
                  };
                };
              }
            ).data.sheet;
            expect(sheet.facts).toMatchObject(facts);
            for (const n of names) expect(sheet.counters[n]).toBe(1);
            expect(sheet.conditions).toEqual(expect.arrayContaining(names));
          }
        }
      for (const [name, value] of Object.entries(facts))
        expect((await bardoIn(dir, "history", "-n", "200")).stdout).toContain(
          `${name} set to "${value}"`,
        );
    },
    120_000 * SLOW,
  );
});
