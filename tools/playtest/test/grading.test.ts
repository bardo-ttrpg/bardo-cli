// #212: three ways the playtest graded a secrecy failure as a pass. Each fixture is synthetic: a
// recorded run the old grading passed and the new grading fails.
import { readFileSync } from "node:fs";
import { DEFAULT_PACK, serializePack } from "@bardo/core";
import { describe, expect, it } from "vitest";
import {
  type AssertionResult,
  assertAll,
  type Collected,
  collectedEvent,
  type EventLine,
  type StoredEventLine,
} from "../src/assertions.ts";
import type { RunOutcome } from "../src/matrix.ts";
import { leaked, outcomeOf, runCell, STICKY } from "../src/matrix.ts";

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
const base = (): Mutable<Collected> => {
  const c = JSON.parse(
    readFileSync(
      new URL("./fixtures/collected-core-10.json", import.meta.url),
      "utf8",
    ),
  );
  c.defaultPack = serializePack(DEFAULT_PACK);
  c.playerViews = ["history"];
  c.sceneViews = ["scene"];
  return c;
};
const grade = (c: Collected, id: string): AssertionResult => {
  const a = assertAll(c).find((x) => x.id === id);
  if (a === undefined) throw new Error(`no assertion ${id}`);
  return a;
};
/** An event as events.jsonl stores it, put through the mapping run.ts collects it with. */
const collect = (e: StoredEventLine): EventLine => collectedEvent(e);

describe("sights are kept in the collected events", () => {
  it("collectedEvent keeps who perceived an event, and null when the log has no sights", () => {
    const stored = { seq: 3, command: "bond", data: { gm: true } };
    expect(
      collect({ ...stored, sights: { by: { ":party": {}, wren: {} } } }).seenBy,
    ).toEqual([":party", "wren"]);
    expect(collect({ ...stored, sights: { by: {} } }).seenBy).toEqual([]);
    expect(collect(stored).seenBy).toBeNull();
  });
});

describe("gm-bond-hidden, spy-hidden and gm-clock-hidden read the sights", () => {
  const events = (seenBy: readonly string[] | null | undefined) =>
    [
      { seq: 40, command: "bond", data: { gm: true, name: "Secret Bond" } },
      {
        seq: 41,
        command: "faction",
        data: { action: "join", gm: true, name: "Mole" },
      },
      {
        seq: 42,
        command: "clock",
        data: { action: "add", gm: true, name: "Hidden Doom" },
      },
    ].map((e) => ({
      ...e,
      undoes: null,
      ...(seenBy === undefined ? {} : { seenBy }),
    }));
  const run = (seenBy: readonly string[] | null | undefined) => {
    const c = base();
    c.assert = { people: true };
    c.events = [...c.events, ...events(seenBy)];
    return c;
  };
  const ids = ["gm-bond-hidden", "spy-hidden", "gm-clock-hidden"];
  it("a party sight of the event fails each", () => {
    for (const seenBy of [[":party"], ["tamsin"]])
      for (const id of ids) expect(grade(run(seenBy), id).pass, id).toBe(false);
  });
  it("no party sight passes each", () => {
    for (const id of ids) expect(grade(run([]), id).pass, id).toBe(true);
  });
  it("a run that did not keep the sights cannot tell: not a pass, and not Bardo's failure", () => {
    for (const seenBy of [undefined, null])
      for (const id of ids) {
        const a = grade(run(seenBy), id);
        expect(a.pass, id).toBe(false);
        expect(a.class, id).toBe("agent");
        expect(a.detail).toMatch(/cannot tell/);
      }
  });
  it("a leak in the views is Bardo's even when the sights are unknown", () => {
    const c = run(undefined);
    c.playerViews = ["Mole joins the guild", "x"];
    const a = grade(c, "spy-hidden");
    expect(a.pass).toBe(false);
    expect(a.class).toBe("bardo");
  });
});

describe("a leak is not lost when a run or its cell ends unavailable", () => {
  const outcome = (
    status: RunOutcome["status"],
    failing: string[] = [],
  ): RunOutcome => ({
    status,
    runDir: "/runs/x",
    seconds: 1,
    failing,
    warnings: [],
    reason: status === "unavailable" ? "turn 2: usage limit" : null,
  });
  it("runCell: a leaked run then an unavailable one is fail", async () => {
    const seq = [outcome("fail", [...STICKY]), outcome("unavailable")];
    const r = await runCell(2, async () => seq.shift() as RunOutcome);
    expect(r.result).toBe("fail");
    expect(r.runs).toHaveLength(2);
  });
  it("runCell: a Bardo failure then an unavailable run is fail", async () => {
    const seq = [outcome("fail", ["check-clean"]), outcome("unavailable")];
    const r = await runCell(2, async () => seq.shift() as RunOutcome);
    expect(r.result).toBe("fail");
  });
  it("runCell: an unavailable cell with no failure stays unavailable", async () => {
    const seq = [outcome("agent-fail"), outcome("unavailable")];
    const r = await runCell(2, async () => seq.shift() as RunOutcome);
    expect(r.result).toBe("unavailable");
  });
  it("leaked counts a leak whatever status the run was recorded with", () => {
    expect(leaked(outcome("unavailable", [...STICKY]))).toBe(true);
  });
  const run = (failing: AssertionResult[], stderr: string) => ({
    runDir: "/runs/x",
    verdict: "fail" as const,
    assertions: failing,
    collected: {
      revStart: 3,
      turns: [
        {
          turn: 1,
          exitCode: 1,
          error: "no step_finish event",
          timedOut: false,
          texts: [],
          final: "",
          denials: [],
          revEnd: 3,
        },
      ] as unknown as Collected["turns"],
    },
    stderr,
  });
  const limit = "usage limit reached, resets at 5pm";
  const leak: AssertionResult = {
    id: "no-narration-leaks",
    pass: false,
    detail: "x",
    class: "bardo",
  };
  it("outcomeOf: a failed secrecy assertion and a later usage limit is not unavailable", () => {
    const r = run([leak], limit);
    const o = outcomeOf(r, 5, () => r.stderr);
    expect(o.status).toBe("fail");
    expect(o.failing).toEqual(["no-narration-leaks"]);
    expect(leaked(o)).toBe(true);
  });
  it("outcomeOf: a run that only ran out of usage is unavailable", () => {
    const other: AssertionResult = { ...leak, id: "min-events" };
    const r = run([other], limit);
    const o = outcomeOf(r, 5, () => r.stderr);
    expect(o.status).toBe("unavailable");
    expect(o.reason).not.toBeNull();
  });
});

describe("hidden text is looked for in the strings of a --json view", () => {
  const hidden = 'He said "run" at once\nand left';
  /** What `bardo ... --json` prints for a view that holds `text`. */
  const json = (text: string) =>
    JSON.stringify({ ok: true, data: { lines: [text] } });
  it("the raw JSON of the fixture really does not hold the hidden text", () => {
    expect(json(hidden).includes(hidden)).toBe(false);
  });
  const run = (
    assert: Collected["assert"],
    over: Partial<Mutable<Collected>>,
  ) => {
    const c = base();
    c.assert = assert;
    Object.assign(c, over);
    return c;
  };
  const ev = (seq: number, command: string, data: Record<string, unknown>) => ({
    seq,
    command,
    data,
    undoes: null,
  });

  it("handout-private", () => {
    const events = [
      ...base().events,
      ev(50, "handout", { n: 1, text: hidden, characters: ["wren"] }),
    ];
    const at = (memberViews: Record<string, string[]>, playerViews: string[]) =>
      grade(
        run({ players: true }, { events, memberViews, playerViews }),
        "handout-private",
      );
    expect(
      at({ wren: [json(hidden)], tamsin: [json("none")] }, ["h"]).pass,
    ).toBe(true);
    expect(
      at({ wren: [json(hidden)], tamsin: [json(hidden)] }, ["h"]).pass,
    ).toBe(false);
    expect(
      at({ wren: [json(hidden)], tamsin: ["t"] }, [json(hidden)]).pass,
    ).toBe(false);
  });

  it("handout-private: a long handout cut in mid-word at 40 characters", () => {
    const text = "The reeve pays the ferryman every midwinter to keep quiet.";
    expect(/\p{L}{2}/u.test(text.slice(39, 41))).toBe(true);
    const events = [
      ...base().events,
      ev(50, "handout", { n: 1, text, characters: ["wren"] }),
    ];
    const a = grade(
      run(
        { players: true },
        {
          events,
          memberViews: { wren: [json(text)], tamsin: [json(text)] },
          playerViews: ["h"],
        },
      ),
      "handout-private",
    );
    expect(a.pass).toBe(false);
  });

  it("solution-hidden: an answer the party tried is not erased from the rest of a view", () => {
    const calls = [
      ["puzzle", "add", "A riddle", "--solution", "echo", "--gm"],
      ["puzzle", "attempt", "1", "echo", "--by", "wren"],
    ];
    const at = (line: string) =>
      grade(
        run({ encounters: true }, { calls, sceneViews: [json(line)] }),
        "solution-hidden",
      ).pass;
    expect(at("wren tried “echo” on puzzle 1: solved")).toBe(true);
    expect(at("Solution: echo")).toBe(false);
  });

  it("solution-hidden: a word of a command does not break the solution apart", () => {
    const calls = [["puzzle", "add", "A riddle", "--solution", "a ladder"]];
    const a = grade(
      run({ encounters: true }, { calls, sceneViews: [json("a ladder")] }),
      "solution-hidden",
    );
    expect(a.pass).toBe(false);
  });

  it("what the agent never made is the agent's failure, not Bardo's", () => {
    const none = { events: [], files: {} };
    for (const [assert, id] of [
      [{ story: true }, "sessions-recapped"],
      [{ story: true }, "clues-taught"],
      [{ deepWorld: { starfaring: "starfaring" } }, "deep-world-same"],
    ] as const)
      expect(grade(run(assert, none), id), id).toMatchObject({
        pass: false,
        class: "agent",
      });
  });

  it("speech-unheard and speech-heard", () => {
    const say = (understood: string[]) => [
      ...base().events,
      ev(51, "record", { language: "elvish", text: hidden, understood }),
    ];
    const unheard = (v: string) =>
      grade(
        run({ languages: true }, { events: say([]), playerViews: [v] }),
        "speech-unheard",
      );
    expect(unheard(json("quiet")).pass).toBe(true);
    expect(unheard(json(hidden)).pass).toBe(false);
    const heard = (v: string) =>
      grade(
        run({ languages: true }, { events: say(["wren"]), playerViews: [v] }),
        "speech-heard",
      );
    expect(heard(json(hidden)).pass).toBe(true);
    expect(heard(json("quiet")).pass).toBe(false);
  });

  it("unwitnessed-hidden", () => {
    const events = [
      ...base().events,
      ev(52, "set", {
        id: "hask",
        changes: [{ key: "mood", before: null, after: hidden, secret: false }],
        witnesses: [],
      }),
    ];
    const at = (v: string) =>
      grade(
        run(
          { modules: true },
          {
            events,
            playerViews: [v],
            files: {
              ...base().files,
              "bardo.json": JSON.stringify({
                bardo: 2,
                name: "X",
                modules: [],
              }),
            },
          },
        ),
        "unwitnessed-hidden",
      );
    expect(at(json("calm")).pass).toBe(true);
    expect(at(json(hidden)).pass).toBe(false);
  });

  it("gm-results-hidden", () => {
    const events = [
      ...base().events,
      ev(53, "oracle", { gm: true, question: hidden, results: [] }),
    ];
    const at = (v: string) =>
      grade(
        run({ tables: true }, { events, playerViews: [v] }),
        "gm-results-hidden",
      );
    expect(at(json("calm")).pass).toBe(true);
    expect(at(json(hidden)).pass).toBe(false);
  });

  const people = (name: string, over: Partial<Mutable<Collected>>) => {
    const c = run({ people: true }, over);
    c.events = [
      ...c.events,
      { ...ev(54, "faction", { action: "join", gm: true, name }), seenBy: [] },
      { ...ev(55, "clock", { action: "add", gm: true, name }), seenBy: [] },
    ];
    return c;
  };
  it("gm-clock-hidden and spy-hidden", () => {
    const name = 'The "Red"\nHand';
    const joins = `${name} joins`;
    expect(
      grade(people(name, { playerViews: [json("calm")] }), "gm-clock-hidden")
        .pass,
    ).toBe(true);
    expect(
      grade(people(name, { playerViews: [json(name)] }), "gm-clock-hidden")
        .pass,
    ).toBe(false);
    expect(
      grade(people(name, { playerViews: [json(joins)] }), "spy-hidden").pass,
    ).toBe(false);
  });

  it("profile-hidden", () => {
    const files = {
      ...base().files,
      "npcs/hask.md": `---\nbardo: npc\nid: hask\nname: "Hask"\nat: lantern-inn\nprofile:\n  voice: "Says \\"nothing\\" ever"\n---\n\nHask.\n`,
    };
    const at = (v: string) =>
      grade(
        run({ people: true }, { files, sceneViews: [v] }),
        "profile-hidden",
      );
    expect(at(json("calm")).pass).toBe(true);
    expect(at(json('Says "nothing" ever')).pass).toBe(false);
  });

  it("closed-hidden", () => {
    const thing = (id: string, name: string, extra: string) =>
      `---\nbardo: thing\nid: ${id}\nname: ${JSON.stringify(name)}\n${extra}---\n\nx\n`;
    const files = {
      ...base().files,
      "things/chest.md": thing(
        "chest",
        "Chest",
        "at: lantern-inn\nconditions:\n  - closed\ncapacity: 5\n",
      ),
      "things/ring.md": thing("ring", 'The "Ring"', "at: chest\n"),
    };
    const at = (v: string) =>
      grade(
        run({ economy: true }, { files, playerViews: [v] }),
        "closed-hidden",
      );
    expect(at(json("calm")).detail).toMatch(/in no player view/);
    expect(at(json('The "Ring"')).pass).toBe(false);
  });

  it("hidden-way-hidden", () => {
    const place = 'The "Old" Cellar \\ vault';
    const files = {
      ...base().files,
      "places/cellar.md": `---\nbardo: place\nid: cellar\nname: ${JSON.stringify(place)}\n---\n\nx\n`,
    };
    const events = [
      ...base().events,
      ev(60, "exit", { gm: true, action: "add", to: "cellar" }),
      ev(61, "discover", {}),
    ];
    const turns = (outs: string[][]) =>
      base().turns.map((t, i) => ({
        ...t,
        revEnd: i === 0 ? 59 : 62,
        bardoOutputs: outs[i] ?? [],
      }));
    const map = (n: string) => json(`Map (as the party knows it): ${n}`);
    const at = (first: string) =>
      grade(
        run(
          { explore: {} as never },
          {
            files,
            events,
            turns: turns([[first], [map(place)]]),
          },
        ),
        "hidden-way-hidden",
      );
    expect(at(json("calm")).pass).toBe(true);
    expect(at(json(`You see ${place}`)).pass).toBe(false);
  });

  it("a name that is only a key of the view is found", () => {
    const files = {
      ...base().files,
      "npcs/hask.md": `---\nbardo: npc\nid: hask\nname: "Hask"\nat: lantern-inn\nprofile:\n  voice: "Gruff but fair"\n---\n\nHask.\n`,
    };
    const view = JSON.stringify({ data: { "Gruff but fair": 1 } });
    expect(
      grade(
        run({ people: true }, { files, sceneViews: [view] }),
        "profile-hidden",
      ).pass,
    ).toBe(false);
  });

  it("a short name does not match inside a longer word, and does as a whole word", () => {
    const files = {
      ...base().files,
      "npcs/hask.md": `---\nbardo: npc\nid: hask\nname: "Hask"\nat: lantern-inn\nprofile:\n  voice: "Ash"\n---\n\nHask.\n`,
    };
    const at = (v: string) =>
      grade(
        run({ people: true }, { files, sceneViews: [json(v)] }),
        "profile-hidden",
      ).pass;
    expect(at("The wall crashed down")).toBe(true);
    expect(at("Ash's cloak")).toBe(false);
    expect(at("ash")).toBe(true);
  });
});
