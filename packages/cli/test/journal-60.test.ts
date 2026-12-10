// Mutation tests for journal.ts (#60): what parseJournal and parseState accept and refuse. A
// journal that parses wrongly could replay a half-written commit or drop one. Pure functions:
// no file system, no clock, no randomness. The fixture is built in beforeEach so a mutant that
// crashes the setup counts as killed.

import { sha256Hex } from "@bardo/core";
import { beforeEach, describe, expect, it } from "vitest";
import { parseJournal, parseState } from "../src/journal.ts";

type Obj = Record<string, unknown>;

const HASH = sha256Hex("before");
const HASH2 = sha256Hex("after");
const hollis = (body: string) =>
  `---\nbardo: npc\nid: hollis\nname: "Hollis"\n---\n${body}`;

let seq = 0;
const eventOf = (s: number): Obj => ({
  v: 1,
  seq: s,
  id: `ev-${s}`,
  ts: "2026-11-18T00:00:00.000Z",
  minute: 0,
  command: "record",
  summary: "x",
  data: {},
  files: [],
  rolls: [],
  undoes: null,
  undoable: true,
});
const voidOf = (s: number): Obj => ({
  v: 1,
  type: "void",
  id: `d-${s}`,
  seq: s,
  ts: "2026-11-18T00:00:00.000Z",
});

let good: () => Obj;
beforeEach(() => {
  seq = 7;
  good = () => ({
    v: 2,
    seq,
    writes: [],
    undo: null,
    prune: null,
    event: JSON.stringify(eventOf(seq)),
    dice: [],
    state: { bardo: 1, revision: seq, clock: 0 },
  });
});

const parse = (j: unknown) => parseJournal(JSON.stringify(j));
const withKey = (k: string, v: unknown) => ({ ...good(), [k]: v });
const without = (k: string) => {
  const j = good();
  delete j[k];
  return j;
};
const aWrite = { path: "npcs/hollis.md", content: hollis("x"), before: HASH };

describe("parseJournal: the whole", () => {
  it("returns exactly the fields of a good journal", () => {
    const j = good();
    expect(parse(j)).toEqual(j);
    expect(Object.keys(parse(j) ?? {})).toEqual([
      "v",
      "seq",
      "writes",
      "undo",
      "prune",
      "event",
      "dice",
      "state",
    ]);
  });

  it("returns the event, the dice and the writes as stored, and drops unknown keys of a write", () => {
    const d = JSON.stringify(voidOf(seq));
    const j: Obj = {
      ...good(),
      writes: [{ ...aWrite, extra: 1 }],
      dice: [d, JSON.stringify({ ...voidOf(seq), id: "d-b" })],
    };
    const p = parseJournal(JSON.stringify(j));
    expect(p?.writes).toEqual([aWrite]);
    expect(p?.dice).toEqual(j.dice);
    expect(p?.event).toBe(good().event);
    expect(p?.state).toEqual(good().state);
  });

  it("refuses text that is not JSON, and JSON that is not an object", () => {
    expect(parseJournal("")).toBeNull();
    expect(parseJournal("{")).toBeNull();
    expect(parseJournal(`${JSON.stringify(good())}x`)).toBeNull();
    for (const t of ["null", "[]", "7", '"x"', "true"])
      expect(parseJournal(t)).toBeNull();
    expect(parseJournal(JSON.stringify([good()]))).toBeNull();
  });

  it("accepts only version 2", () => {
    for (const v of [1, 3, 0, "2", null, [2], true])
      expect(parse(withKey("v", v))).toBeNull();
    expect(parse(without("v"))).toBeNull();
  });
});

describe("parseJournal: seq", () => {
  const at = (s: unknown) => ({
    ...good(),
    seq: s,
    state: { bardo: 1, revision: s, clock: 0 },
    event: JSON.stringify(eventOf(s as number)),
  });

  it("accepts 1 and the largest seq, refuses 0 and beyond", () => {
    expect(parse(at(1))?.seq).toBe(1);
    expect(parse(at(10 ** 12))?.seq).toBe(10 ** 12);
    expect(parse(at(10 ** 12 + 1))).toBeNull();
    expect(parse(at(0))).toBeNull();
    expect(parse(at(-1))).toBeNull();
    expect(parse(at(1.5))).toBeNull();
    expect(parse(at("1"))).toBeNull();
    expect(parse(at(null))).toBeNull();
  });

  it("refuses a missing seq", () => {
    expect(parse(without("seq"))).toBeNull();
  });

  it("refuses a state whose revision is not the seq", () => {
    expect(
      parse({ ...good(), state: { bardo: 1, revision: seq - 1, clock: 0 } }),
    ).toBeNull();
    expect(
      parse({ ...good(), state: { bardo: 1, revision: seq + 1, clock: 0 } }),
    ).toBeNull();
  });

  it("refuses an event or a dice line of another seq", () => {
    expect(
      parse(withKey("event", JSON.stringify(eventOf(seq - 1)))),
    ).toBeNull();
    expect(
      parse(withKey("event", JSON.stringify(eventOf(seq + 1)))),
    ).toBeNull();
    expect(
      parse(withKey("dice", [JSON.stringify(voidOf(seq - 1))])),
    ).toBeNull();
    expect(
      parse(withKey("dice", [JSON.stringify(voidOf(seq + 1))])),
    ).toBeNull();
    expect(
      parse(
        withKey("dice", [
          JSON.stringify(voidOf(seq)),
          JSON.stringify(voidOf(seq + 1)),
        ]),
      ),
    ).toBeNull();
  });
});

describe("parseJournal: shapes of the top-level fields", () => {
  it("needs writes and dice to be arrays and the event a string", () => {
    for (const v of [null, {}, "[]", 0])
      expect(parse(withKey("writes", v))).toBeNull();
    for (const v of [null, {}, "[]", 0])
      expect(parse(withKey("dice", v))).toBeNull();
    // an array of one string coerces to that string: it must not stand for the event line
    for (const v of [
      null,
      eventOf(seq),
      7,
      ["x"],
      [JSON.stringify(eventOf(seq))],
    ])
      expect(parse(withKey("event", v))).toBeNull();
    expect(parse(without("writes"))).toBeNull();
    expect(parse(without("dice"))).toBeNull();
    expect(parse(without("event"))).toBeNull();
    expect(parse(without("state"))).toBeNull();
  });

  it("needs a valid state", () => {
    const bad: unknown[] = [
      null,
      [],
      "x",
      { bardo: 2, revision: seq, clock: 0 },
      { bardo: "1", revision: seq, clock: 0 },
      { revision: seq, clock: 0 },
      { bardo: 1, clock: 0 },
      { bardo: 1, revision: seq },
      { bardo: 1, revision: seq, clock: -1 },
      { bardo: 1, revision: String(seq), clock: 0 },
    ];
    for (const s of bad) expect(parse(withKey("state", s))).toBeNull();
  });

  it("keeps the state's other fields", () => {
    const state = { bardo: 1, revision: seq, clock: 5, extra: { a: 1 } };
    expect(parse(withKey("state", state))?.state).toEqual(state);
  });
});

describe("parseJournal: writes", () => {
  const w = (over: Obj) => ({ ...aWrite, ...over });
  const refused = (writes: unknown[]) =>
    expect(parse(withKey("writes", writes))).toBeNull();

  it("accepts a write with content or with null content, and a before hash or null", () => {
    const ws = [
      aWrite,
      { path: "npcs/mara.md", content: null, before: null },
      {
        path: "npcs/oren.md",
        content: hollis("y").replace("hollis", "oren"),
        before: null,
      },
    ];
    expect(parse(withKey("writes", ws))?.writes).toEqual(ws);
  });

  it("keeps the order of the writes", () => {
    const ws = [
      { path: "npcs/b.md", content: null, before: HASH2 },
      { path: "npcs/a.md", content: null, before: HASH },
    ];
    expect(parse(withKey("writes", ws))?.writes).toEqual(ws);
  });

  it("refuses a write that is not a record", () => {
    refused([null]);
    refused(["npcs/hollis.md"]);
    refused([[aWrite]]);
    refused([7]);
  });

  it("refuses a path that is not a string or not one Bardo writes", () => {
    refused([w({ path: 7 })]);
    refused([w({ path: undefined })]);
    refused([w({ path: ["npcs/hollis.md"] })]);
    refused([w({ path: "../escape.md" })]);
    refused([w({ path: "/etc/escape.md" })]);
    refused([w({ path: ".bardo/state.json" })]);
    refused([w({ path: ".bardo/pending.json" })]);
    refused([w({ path: "npcs/Agents.md" })]);
    refused([w({ path: "sessions/CLAUDE.md" })]);
    refused([w({ path: ".mcp.json" })]);
  });

  it("refuses the same path twice, even with other content", () => {
    refused([aWrite, aWrite]);
    refused([aWrite, w({ content: null })]);
  });

  it("refuses content that is neither a string nor null", () => {
    refused([w({ content: undefined })]);
    refused([w({ content: 7 })]);
    refused([w({ content: {} })]);
    refused([w({ content: false })]);
  });

  it("refuses a before that is neither a hash nor null", () => {
    refused([w({ before: undefined })]);
    refused([w({ before: "abc" })]);
    refused([w({ before: HASH.toUpperCase() })]);
    refused([w({ before: `${HASH}0` })]);
    refused([w({ before: 7 })]);
  });

  it("refuses content that is not a valid file of its path", () => {
    refused([w({ content: "not an npc file" })]);
    refused([w({ content: hollis("x").replace("id: hollis", "id: other") })]);
  });
});

describe("parseJournal: undo", () => {
  const blob = (over: Obj = {}) => ({
    v: 1,
    seq,
    files: [{ path: "npcs/hollis.md", before: hollis("x"), after: HASH }],
    ...over,
  });

  it("keeps a valid undo image", () => {
    const j = withKey("undo", blob());
    expect(parse(j)?.undo).toEqual(blob());
  });

  it("keeps the engine state an undo image records", () => {
    const u = blob({
      state: { before: { clock: 0 }, after: HASH2 },
      files: [],
    });
    expect(parse(withKey("undo", u))?.undo).toEqual(u);
  });

  it("refuses an image of another seq", () => {
    expect(parse(withKey("undo", blob({ seq: seq - 1 })))).toBeNull();
    expect(parse(withKey("undo", blob({ seq: seq + 1 })))).toBeNull();
  });

  it("refuses an image that is not valid, and a missing undo", () => {
    expect(parse(withKey("undo", blob({ v: 2 })))).toBeNull();
    expect(parse(withKey("undo", blob({ files: "x" })))).toBeNull();
    expect(parse(withKey("undo", "x"))).toBeNull();
    expect(parse(withKey("undo", []))).toBeNull();
    expect(parse(without("undo"))).toBeNull();
  });
});

describe("parseJournal: prune", () => {
  const pruning = (p: unknown) => parse(withKey("prune", p));

  it("keeps a path of an earlier undo image", () => {
    expect(pruning(".bardo/undo/1.json")?.prune).toBe(".bardo/undo/1.json");
    expect(pruning(`.bardo/undo/${seq - 1}.json`)?.prune).toBe(
      `.bardo/undo/${seq - 1}.json`,
    );
    expect(pruning(".bardo/undo/000000000000006.json")?.prune).toBe(
      ".bardo/undo/000000000000006.json",
    );
  });

  it("refuses the image of the commit itself, a later one and number 0", () => {
    expect(pruning(`.bardo/undo/${seq}.json`)).toBeNull();
    expect(pruning(`.bardo/undo/${seq + 1}.json`)).toBeNull();
    expect(pruning(".bardo/undo/0.json")).toBeNull();
    expect(pruning(".bardo/undo/00.json")).toBeNull();
  });

  it("refuses anything that is not exactly an undo image path", () => {
    for (const p of [
      "",
      "npcs/hollis.md",
      ".bardo/undo/.json",
      ".bardo/undo/a.json",
      ".bardo/undo/-1.json",
      ".bardo/undo/1.5.json",
      ".bardo/undo/1.jsonx",
      ".bardo/undo/1json",
      "x.bardo/undo/1.json",
      "../.bardo/undo/1.json",
      "/.bardo/undo/1.json",
      "bardo/undo/1.json",
      ".bardo/undo/1/2.json",
      ".bardo/undo/../undo/1.json",
      ".bardo/undo/1.json\n",
      "\n.bardo/undo/1.json",
      ".bardo/undo/ 1.json",
      ".bardo/undo/1.JSON",
      ".bardo/UNDO/1.json",
      ".Bardo/undo/1.json",
      ".bardo/undo/1.json/",
      ".bardox/undo/1.json",
      ".bardo/undox/1.json",
      ".bardo/undo/\u0661.json",
      ".bardo\\undo\\1.json",
      "xbardo/undo/1.json",
      ".bardo/undo//1.json",
      ".bardo/1.json",
      "/undo/1.json",
    ])
      expect(pruning(p)).toBeNull();
  });

  it("refuses an image number of sixteen digits", () => {
    seq = 10 ** 12;
    const long = `.bardo/undo/${"1".repeat(16)}.json`;
    const j = {
      ...good(),
      seq,
      state: { bardo: 1, revision: seq, clock: 0 },
      event: JSON.stringify(eventOf(seq)),
    };
    expect(parse({ ...j, prune: long })).toBeNull();
    const fifteen = `.bardo/undo/${"1".repeat(15)}.json`;
    expect(parse({ ...j, prune: fifteen })).toBeNull();
    expect(parse({ ...j, prune: ".bardo/undo/99999999999.json" })?.prune).toBe(
      ".bardo/undo/99999999999.json",
    );
  });

  it("refuses a prune that is neither null nor a string, and a missing one", () => {
    for (const p of [7, {}, [], false, [".bardo/undo/1.json"]])
      expect(pruning(p)).toBeNull();
    expect(parse(without("prune"))).toBeNull();
  });
});

describe("parseJournal: the event line", () => {
  it("refuses an event that is not one valid event line", () => {
    const ev = JSON.stringify(eventOf(seq));
    for (const e of [
      "",
      "{",
      "null",
      "[]",
      JSON.stringify({ ...eventOf(seq), v: 2 }),
      JSON.stringify({ ...eventOf(seq), seq: 0 }),
      JSON.stringify({ ...eventOf(seq), id: 7 }),
    ])
      expect(parse(withKey("event", e))).toBeNull();
    expect(parse(withKey("event", ev))?.event).toBe(ev);
  });

  it("refuses an event with a line break, a carriage return, or one at either end", () => {
    const ev = JSON.stringify(eventOf(seq));
    for (const e of [
      `${ev}\n`,
      `\n${ev}`,
      `${ev}\r`,
      `\r${ev}`,
      `${ev}\r\n`,
      ev.replace(`"v":1,`, `"v":1,\n`),
      ev.replace(`"v":1,`, `"v":1,\r`),
    ])
      expect(parse(withKey("event", e))).toBeNull();
  });
});

describe("parseJournal: the dice lines", () => {
  const line = (over: Obj = {}) => JSON.stringify({ ...voidOf(seq), ...over });
  const roll = () =>
    JSON.stringify({
      v: 1,
      type: "roll",
      id: "d-r",
      seq,
      ts: "2026-11-18T00:00:00.000Z",
      expr: "1d6",
      total: 4,
      terms: [],
      who: null,
      reason: null,
      check: null,
      minute: 0,
    });

  it("keeps every line, void or roll, in order, as text", () => {
    const dice = [line(), roll(), line({ id: "d-c" })];
    expect(parse(withKey("dice", dice))?.dice).toEqual(dice);
    expect(parse(withKey("dice", [roll()]))?.dice).toEqual([roll()]);
  });

  it("refuses a line that is not a string or not a valid dice line", () => {
    for (const d of [
      7,
      null,
      voidOf(seq),
      "",
      "{",
      "null",
      line({ v: 2 }),
      line({ id: 7 }),
      line({ type: "other" }),
      line({ seq: 0 }),
    ])
      expect(parse(withKey("dice", [d]))).toBeNull();
    expect(parse(withKey("dice", [line(), 7]))).toBeNull();
    expect(parse(withKey("dice", [7, line()]))).toBeNull();
  });

  it("refuses a line with a line break or carriage return, anywhere", () => {
    const l = line();
    for (const d of [
      `${l}\n`,
      `\n${l}`,
      `${l}\r`,
      `\r${l}`,
      l.replace(`"v":1,`, `"v":1,\n`),
      l.replace(`"v":1,`, `"v":1,\r`),
    ])
      expect(parse(withKey("dice", [d]))).toBeNull();
    expect(parse(withKey("dice", [line(), `${l}\n`]))).toBeNull();
  });
});

describe("parseJournal: the index shards", () => {
  const shard = (path: unknown, content: unknown = "{}") => ({ path, content });
  const parsed = (index: unknown) => parse(withKey("index", index));

  it("is absent from the result when the journal has none, or none usable", () => {
    expect("index" in (parse(good()) ?? { index: 1 })).toBe(false);
    for (const idx of [
      [],
      null,
      "x",
      7,
      {},
      { 0: shard(".bardo/index/00.json") },
      [7, null, "x", []],
      [shard(7)],
      [shard([".bardo/index/01.json"])],
      [shard(".bardo/index/zz.json")],
      [{ content: "{}" }],
    ])
      expect("index" in (parsed(idx) ?? { index: 1 })).toBe(false);
    expect(parsed([])).not.toBeNull();
  });

  it("keeps a valid shard write, with its content or null", () => {
    expect(
      parsed([
        shard(".bardo/index/0a.json", "S"),
        shard(".bardo/index/3f.json", null),
      ])?.index,
    ).toEqual([
      { path: ".bardo/index/0a.json", content: "S" },
      { path: ".bardo/index/3f.json", content: null },
    ]);
  });

  it("makes content that is not a string null", () => {
    for (const c of [7, {}, [], false, true, null])
      expect(parsed([shard(".bardo/index/01.json", c)])?.index).toEqual([
        { path: ".bardo/index/01.json", content: null },
      ]);
    expect(parsed([{ path: ".bardo/index/01.json" }])?.index).toEqual([
      { path: ".bardo/index/01.json", content: null },
    ]);
    expect(parsed([shard(".bardo/index/01.json", "")])?.index).toEqual([
      { path: ".bardo/index/01.json", content: "" },
    ]);
  });

  it("drops what is not a shard path, and keeps the usable writes around it", () => {
    const ok1 = shard(".bardo/index/01.json", "a");
    const ok2 = shard(".bardo/index/02.json", "b");
    expect(
      parsed([
        ok1,
        7,
        null,
        shard(".bardo/index/0A.json"),
        shard(".bardo/index/1.json"),
        shard(".bardo/index/001.json"),
        shard("npcs/hollis.md"),
        shard(".bardo/index/01.jsonx"),
        shard("x.bardo/index/01.json"),
        shard(".bardo/index/zz.json"),
        shard(".bardo/index/g0.json"),
        shard(".bardo/index/0g.json"),
        shard(".bardo/index/40.json"),
        ok2,
      ])?.index,
    ).toEqual([ok1, ok2]);
  });

  it("keeps the first of two writes to one shard", () => {
    expect(
      parsed([
        shard(".bardo/index/03.json", "first"),
        shard(".bardo/index/03.json", "second"),
        shard(".bardo/index/04.json", "x"),
      ])?.index,
    ).toEqual([
      { path: ".bardo/index/03.json", content: "first" },
      { path: ".bardo/index/04.json", content: "x" },
    ]);
  });

  it("never lets a bad shard block the replay, and leaves the rest of the journal as it is", () => {
    const j = { ...good(), index: [7, shard(".bardo/index/zz.json")] };
    expect(parse(j)).toEqual(good());
  });
});

describe("parseState", () => {
  it("returns a valid state with all its fields", () => {
    const s = { bardo: 1, revision: 3, clock: 90, extra: [1] };
    expect(parseState(JSON.stringify(s))).toEqual(s);
    expect(parseState('{"bardo":1,"revision":0,"clock":0}')).toEqual({
      bardo: 1,
      revision: 0,
      clock: 0,
    });
  });

  it("returns null for text that is not JSON or not a state", () => {
    for (const t of [
      "",
      "{",
      "null",
      "[]",
      "7",
      '"x"',
      '{"bardo":2,"revision":1,"clock":0}',
      '{"bardo":1,"revision":-1,"clock":0}',
      '{"bardo":1,"revision":1.5,"clock":0}',
      '{"bardo":1,"revision":1000000000001,"clock":0}',
      '{"bardo":1,"revision":"1","clock":0}',
      '{"revision":1,"clock":0}',
      '{"bardo":1,"clock":0}',
      '{"bardo":1,"revision":1}',
      '{"bardo":1,"revision":1,"clock":-1}',
    ])
      expect(parseState(t)).toBeNull();
    expect(
      parseState('{"bardo":1,"revision":1000000000000,"clock":0}')?.revision,
    ).toBe(10 ** 12);
  });
});
