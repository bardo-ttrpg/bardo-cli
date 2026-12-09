// move and travel, decided in core.
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { decideMove, decideRoute, decideTravel } from "../src/commands/move.ts";
import type { Plan } from "../src/commands/plan.ts";
import { decideSchedule } from "../src/commands/time.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { isRefusal, type Refusal } from "../src/errors.ts";
import { defaultEngine, type EngineState } from "../src/state.ts";
import type { CommitContext, Entity, Knowledge } from "../src/world.ts";
import { written } from "./helpers.ts";

const ok = (r: unknown): Plan => {
  if (isRefusal(r)) throw new Error(`${r.code}: ${r.message}`);
  return r as Plan;
};
const code = (r: unknown) => (isRefusal(r) ? (r as Refusal).code : "OK");
const ent = (text: string): Entity => {
  const { header, body } = parseEntityFile(text);
  return { path: `${header!.kind}s/${header!.id}.md`, header: header!, body };
};
const place = (id: string, exits: string[]) =>
  ent(
    `---\nbardo: place\nid: ${id}\nname: "${id.toUpperCase()}"\n${exits.length ? `exits:\n${exits.map((x) => `  - ${x}`).join("\n")}\n` : ""}---\n`,
  );
const entities = new Map(
  [
    place("a", ["b: 10", "x"]),
    place("b", ["a: 10", "c: 20"]),
    place("c", ["b: 20", "d: 30"]),
    place("d", ["c: 30"]),
    place("x", []),
    ent('---\nbardo: character\nid: wren\nname: "Wren"\nat: a\n---\n'),
    ent('---\nbardo: character\nid: tam\nname: "Tam"\nat: a\n---\n'),
    ent('---\nbardo: npc\nid: guard\nname: "Guard"\nat: c\n---\n'),
    ent('---\nbardo: npc\nid: crow\nname: "Crow"\nat: b\n---\n'),
  ].map((e) => [e.header.id, e]),
);
const config = {
  ...defaultConfig("T"),
  party: ["wren", "tam"],
  travel: { modes: { foot: 1, horse: 0.5 } },
};
const knowledge = (holder: string): Knowledge => ({
  path: `knowledge/${holder}.md`,
  holder,
  text: null,
  claims: [],
});
const world = { config, entities, calendar: null, knowledge, session: null };
const ctx = (state: EngineState, seq = 7): CommitContext => ({
  seq,
  ts: "2026-11-19T10:00:00.000Z",
  today: "2026-11-19",
  secret: () => "",
  minute: state.clock,
  state,
});
const at = (p: Plan, id: string) => {
  const c = p.changes.find((x) => x.path === `characters/${id}.md`);
  return c ? parseEntityFile(written(c)).header?.at : undefined;
};

describe("move", () => {
  const move = (
    input: Partial<Parameters<typeof decideMove>[0]>,
    state = defaultEngine,
  ) =>
    decideMove(
      { ids: ["wren", "tam"], to: "b", force: false, reason: null, ...input },
      world,
      ctx(state),
    );
  it("moves along an exit and advances the clock by the leg", () => {
    const p = ok(move({}));
    expect(at(p, "wren")).toBe("b");
    expect(at(p, "tam")).toBe("b");
    expect((p.state as EngineState).clock).toBe(10);
    expect(p.data).toMatchObject({ witnesses: ["wren", "tam"], forced: false });
  });
  it("refuses a place with no exit there, listing the exits", () => {
    const r = move({ to: "c" });
    expect(code(r)).toBe("NO_EXIT");
    expect((r as Refusal).hint).toMatch(/Exits: B \[b\] \(10 min\), X \[x\]/);
  });
  it("an exit without a time moves with a warning and no time", () => {
    const p = ok(move({ to: "x" }));
    expect((p.state as EngineState).clock).toBe(0);
    expect(p.warnings.map((w) => w.code)).toEqual(["LEG_TIME_UNKNOWN"]);
  });
  it("--force needs a reason, skips the exit check, takes no time and is flagged", () => {
    expect(code(move({ to: "d", force: true }))).toBe("REASON_REQUIRED");
    const p = ok(move({ to: "d", force: true, reason: "The portal opens" }));
    expect(at(p, "wren")).toBe("d");
    expect((p.state as EngineState).clock).toBe(0);
    expect(p.summary).toMatch(/\[forced: The portal opens\]/);
  });
  it("refuses someone already there, a non-place and a thing", () => {
    expect(code(move({ to: "a" }))).toBe("ALREADY_THERE");
    expect(code(move({ to: "guard" }))).toBe("NOT_A_PLACE");
    expect(code(move({ ids: ["nobody"] }))).toBe("UNKNOWN_ENTITY");
    expect(code(move({ ids: ["a"] }))).toBe("NOT_A_CHARACTER");
  });
});

describe("travel", () => {
  const travel = (
    input: Partial<Parameters<typeof decideTravel>[0]>,
    state = defaultEngine,
  ) =>
    decideTravel(
      { ids: ["wren", "tam"], to: "d", by: null, ...input },
      world,
      ctx(state),
    );
  it("takes the route leg by leg and advances the clock by their sum", () => {
    const p = ok(travel({}));
    expect(at(p, "wren")).toBe("d");
    expect((p.state as EngineState).clock).toBe(60);
    expect(
      (p.data.legs as { from: string; to: string; scaled: number }[]).map(
        (l) => [l.from, l.to, l.scaled],
      ),
    ).toEqual([
      ["a", "b", 10],
      ["b", "c", 20],
      ["c", "d", 30],
    ]);
  });
  it("a mode multiplies the minutes; an unknown mode is BAD_INPUT", () => {
    expect((ok(travel({ by: "horse" })).state as EngineState).clock).toBe(30);
    expect(code(travel({ by: "boat" }))).toBe("BAD_INPUT");
  });
  it("refuses travellers who start apart, and an untimed leg, naming it", () => {
    const apart = new Map(entities);
    const tam = entities.get("tam")!;
    apart.set("tam", { ...tam, header: { ...tam.header, at: "b" } });
    expect(
      code(
        decideTravel(
          { ids: ["wren", "tam"], to: "d", by: null },
          { ...world, entities: apart },
          ctx(defaultEngine),
        ),
      ),
    ).toBe("NOT_TOGETHER");
    const untimed = new Map(entities);
    untimed.set("c", place("c", ["b: 20", "d"]));
    const r = decideTravel(
      { ids: ["wren"], to: "d", by: null },
      { ...world, entities: untimed },
      ctx(defaultEngine),
    );
    expect(code(r)).toBe("LEG_TIME_UNKNOWN");
    expect((r as Refusal).message).toMatch(/from C to D/);
  });
  it("fires consequences at their times along the way, seen by whoever is there then", () => {
    let s = defaultEngine;
    const sched = (text: string, inn: string, where: string) => {
      s = ok(
        decideSchedule(
          { text, in: inn, at: where, gm: false },
          world,
          ctx(s, 2),
        ),
      ).state as EngineState;
    };
    sched("A crow calls at B.", "5m", "b"); // the party has not reached B yet
    sched("A bell rings at B.", "10m", "b"); // they arrive at B at 10
    sched("Hooves on the road to C.", "20m", "c"); // they are on the road
    const p = ok(travel({}, s));
    const fired = (
      p.output as { fired: { text: string; witnesses: string[] }[] }
    ).fired.map((f) => [f.text, f.witnesses]);
    expect(fired).toEqual([
      ["A crow calls at B.", ["crow"]],
      ["A bell rings at B.", ["crow", "tam", "wren"]],
      ["Hooves on the road to C.", ["guard"]],
    ]);
  });
});

describe("the party's reply about an NPC it does not see (issue #122)", () => {
  const hint = "--gm-reply gives the whole reply.";
  const refusal = (r: unknown) => {
    if (!isRefusal(r)) throw new Error("not refused");
    return { code: r.code, message: r.message, hint: r.hint };
  };
  // the owl stands with the party at A; the guard alone at C
  const owl = ent('---\nbardo: npc\nid: owl\nname: "Owl"\nat: a\n---\n');
  const seen = { ...world, entities: new Map(entities).set("owl", owl) };
  it("a journey or route of an unseen NPC already there reads as no route; the GM's, as before", () => {
    const route = (ids: string[], to: string, gmView = false) =>
      decideRoute({ ids, to, by: null }, { ...seen, gmView }, defaultEngine);
    const travel = (ids: string[], to: string, gmView = false) =>
      decideTravel(
        { ids, to, by: null },
        { ...seen, gmView },
        ctx(defaultEngine),
      );
    for (const decide of [route, travel]) {
      expect(refusal(decide(["guard"], "c"))).toEqual({
        code: "NO_ROUTE",
        message: "Guard cannot go to C: no route of exits leads there.",
        hint,
      });
      expect(refusal(decide(["guard"], "c", true))).toEqual({
        code: "ALREADY_THERE",
        message: "They are already at C.",
        hint: null,
      });
      // one the party sees there is already there
      expect(refusal(decide(["owl"], "a"))).toEqual({
        code: "ALREADY_THERE",
        message: "Owl cannot go to A: already there.",
        hint,
      });
    }
  });
  it("a refusal in the party's reply starts with a capital where that keeps its length", () => {
    const shownAs = (name: string) => ({
      ...seen,
      display: (id: string) =>
        id === "guard" ? { name } : { id, name: id.toUpperCase() },
    });
    const move = (name: string, gmView = false) =>
      decideMove(
        { ids: ["guard"], to: "a", force: false, reason: null },
        { ...shownAs(name), gmView },
        ctx(defaultEngine),
      );
    expect(refusal(move("a hooded guard")).message).toBe(
      "A hooded guard cannot go to A: no exit leads straight there.",
    );
    expect(refusal(move("ßtraße guard")).message).toBe(
      "ßtraße guard cannot go to A: no exit leads straight there.",
    );
    // the GM's reply is as it was written
    expect(refusal(move("a hooded guard", true)).message).toBe(
      "a hooded guard cannot go straight to A from C.",
    );
  });
});
