// M14 part 2: downtime decided in core. One plan runs the clock for whole periods, rolls each
// period's check for each one doing it, and pays the cost; every refusal draws no die.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  decideDowntime,
  MAX_DOWNTIME_PERIODS,
} from "../src/commands/downtime.ts";
import type { RuleLookup } from "../src/commands/roll.ts";
import { MAX_CONDITIONS, MAX_COUNTER } from "../src/entity/entityFile.ts";
import { isRefusal } from "../src/errors.ts";
import type { Rng } from "../src/rng.ts";
import { parseActivity } from "../src/rules/activity.ts";
import { MAX_CHANGE } from "../src/rules/effects.ts";
import { approveRuleText, parseRuleFile, ruleHash } from "../src/rules/rule.ts";
import type { CommitContext, Entity } from "../src/world.ts";
import { lcgRng } from "./helpers.ts";

const RULE = approveRuleText(
  "---\nbardo: rule\nid: practice\nstatus: draft\nroll: 2d6+GRIT\nbands:\n  - 9+: good\n  - -8: poor\n---\n\n# Practice\n",
);
const parsed = parseRuleFile(RULE);
const lookup = { text: RULE, parse: parsed } as RuleLookup;
const activity = (every: string, cost = "  - self coin -1\n") =>
  `---\nbardo: activity\nid: drill\ncheck: practice\nevery: ${every}\ncost:\n${cost}results:\n  - good: self skill +1\n  - poor: self gains tired for 1d\n---\n`;

const person = (id: string, coin: number): Entity => ({
  path: `characters/${id}.md`,
  header: {
    kind: "character",
    id,
    name: id.toUpperCase(),
    at: "yard",
    exits: [],
    facts: { grit: 1 },
    counters: { coin, skill: 0 },
    conditions: [],
    managed: {},
    secret: {},
    extra: [],
  },
  body: "",
});
const yard: Entity = {
  path: "places/yard.md",
  header: {
    ...person("yard", 0).header,
    kind: "place",
    at: null,
    counters: {},
    facts: {},
  },
  body: "",
};
const world = (every: string, coin: number) => ({
  config: {
    bardo: 2 as const,
    name: "T",
    party: ["ana", "bo"],
    modules: ["downtime"],
    dice: null,
    style: { tone: null, narration: null },
  },
  entities: new Map([
    ["ana", person("ana", coin)],
    ["bo", person("bo", coin)],
    ["yard", yard],
  ]),
  calendar: null,
  knowledge: (holder: string) => ({
    path: `knowledge/${holder}.md`,
    holder,
    text: null,
    claims: [],
  }),
  session: null,
  activity: () => ({ text: activity(every) }),
  rule: () => lookup,
  recorded: new Set([`practice:${ruleHash(RULE)}`]),
  combatOn: false,
  currency: null,
});
const ctx: CommitContext = {
  seq: 4,
  ts: "2026-11-26T00:00:00.000Z",
  today: "2026-11-26",
  secret: () => "",
  minute: 600,
};
const counting = (inner: Rng) => {
  let n = 0;
  return {
    rng: {
      int: (m: number) => {
        n++;
        return inner.int(m);
      },
    } as Rng,
    draws: () => n,
  };
};

describe("the activity file", () => {
  it("reads its check, period, costs and results, and refuses what it cannot pay from", () => {
    const p = parseActivity(activity("week"));
    expect(p.ok && p.rule).toMatchObject({
      id: "drill",
      check: "practice",
      every: "week",
    });
    expect(parseActivity(activity("month")).ok).toBe(false);
    const inResults = parseActivity(activity("day", "  - self skill -1\n"));
    expect(!inResults.ok && inResults.issue).toBe("COST_IN_RESULTS");
    const purse = parseActivity(activity("day", "  - purse -3\n"));
    expect(purse.ok && purse.rule.costs).toEqual([
      { kind: "purse", amount: 3 },
    ]);
    expect(parseActivity(activity("day", "  - self coin +1\n")).ok).toBe(false);
  });
});

describe("decideDowntime", () => {
  it("refuses before rolling what only a mix of bands over the periods could not hold", () => {
    const full = person("ana", 9);
    full.header.conditions.push(
      ...Array.from({ length: MAX_CONDITIONS - 1 }, (_, i) => `c${i}`),
    );
    const base = world("day", 9);
    const w = {
      ...base,
      entities: new Map([...base.entities, ["ana", full]]),
      activity: () => ({
        text: activity("day")
          .replace("self skill +1", "self gains keen")
          .replace("self gains tired for 1d", "self gains tired"),
      }),
    };
    const run = (duration: string) =>
      decideDowntime(
        { activity: "drill", who: "ana", with: [], duration, reason: null },
        w,
        ctx,
        {
          int: () => {
            throw new Error("rolled");
          },
        },
      );
    const two = run("2d");
    expect(isRefusal(two) && two.code).toBe("TOO_LARGE");
    // one period holds either band
    expect(() => run("1d")).toThrow("rolled");
  });

  // good and poor results as lines of the activity; dice are not rolled
  const attempt = (
    good: string,
    poor: readonly string[],
    periods: number,
    who = "ana",
    base = world("day", 100),
  ) => {
    const text = activity("day").replace(
      /results:\n[\s\S]*---\n$/,
      `results:\n${[`good: ${good}`, ...poor.map((p) => `poor: ${p}`)].map((l) => `  - ${l}\n`).join("")}---\n`,
    );
    return decideDowntime(
      {
        activity: "drill",
        who,
        with: [],
        duration: `${periods}d`,
        reason: null,
      },
      { ...base, activity: () => ({ text }) },
      ctx,
      {
        int: () => {
          throw new Error("rolled");
        },
      },
    );
  };

  /** ana's skill, `room` below the counter limit. */
  const near = (room: number) => {
    const ana = person("ana", 100);
    ana.header.counters.skill = MAX_COUNTER - room;
    const base = world("day", 100);
    return { ...base, entities: new Map([...base.entities, ["ana", ana]]) };
  };

  it("counts each period as one band: timers, --gm masks and counters", () => {
    const timed = ["self gains tired for 1d", "self gains sore for 1d"];
    for (const periods of [22, 30])
      expect(() => attempt("self gains proud for 1d", timed, periods)).toThrow(
        "rolled",
      );
    const base = world("day", 100);
    const npc = person("cal", 100);
    npc.header.kind = "npc";
    const gm = { ...base, entities: new Map([...base.entities, ["cal", npc]]) };
    expect(() =>
      attempt(
        "self gains proud",
        ["self gains tired", "self gains sore"],
        22,
        "cal",
        gm,
      ),
    ).toThrow("rolled");
    expect(() =>
      attempt("self skill +20", ["self skill +20"], 2, "ana", near(50)),
    ).toThrow("rolled");
  });

  it("refuses a counter exactly when some mix of bands takes it past the limit (property)", () => {
    const change = fc.tuple(
      fc.constantFrom("+", "-", "="),
      fc.integer({ min: 0, max: MAX_CHANGE }),
    );
    fc.assert(
      fc.property(
        change,
        change,
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 0, max: 3 * MAX_CHANGE }),
        (good, poor, periods, room) => {
          let values = [MAX_COUNTER - room];
          let over = false;
          for (let n = 0; n < periods; n++) {
            values = values.flatMap((v) =>
              [good, poor].map(([op, x]) =>
                op === "=" ? x : op === "+" ? v + x : v - x,
              ),
            );
            over ||= values.some((v) => Math.abs(v) > MAX_COUNTER);
          }
          let refused = false;
          try {
            const p = attempt(
              `self skill ${good.join("")}`,
              [`self skill ${poor.join("")}`],
              periods,
              "ana",
              near(room),
            );
            expect(isRefusal(p) && p.code).toBe("USAGE");
            refused = true;
          } catch (e) {
            if (!(e instanceof Error && e.message === "rolled")) throw e;
          }
          expect(refused).toBe(over);
        },
      ),
    );
  });

  it("runs the clock whole periods and rolls each one's check once a period (property)", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("day", "week"),
        fc.integer({ min: 1, max: MAX_DOWNTIME_PERIODS }),
        fc.boolean(),
        fc.integer({ min: 1, max: 1e6 }),
        (every, asked, both, seed) => {
          // a downtime runs at most 100 days, as time advance does: 14 weeks
          const periods = every === "week" ? Math.min(asked, 14) : asked;
          const days = every === "week" ? periods * 7 : periods;
          const w = world(every, 1000);
          const p = decideDowntime(
            {
              who: "ana",
              with: both ? ["bo"] : [],
              activity: "drill",
              duration: `${days}d`,
              reason: null,
            },
            w,
            ctx,
            lcgRng(seed),
          );
          if (isRefusal(p)) throw new Error(`${p.code}: ${p.message}`);
          const doers = both ? 2 : 1;
          expect(p.state?.clock).toBe(600 + days * 1440);
          expect(p.rolls.filter((r) => r.check === "practice")).toHaveLength(
            periods * doers,
          );
          expect(p.output.periods).toHaveLength(periods * doers);
          const coin = p.output.periods
            .flatMap((x) => x.applied)
            .filter((a) => a.kind === "counter" && a.counter === "coin");
          expect(coin).toHaveLength(periods * doers);
          expect(new Set(p.rolls.map((r) => r.id)).size).toBe(p.rolls.length);
        },
      ),
      { numRuns: 120 },
    );
  });

  it("refuses before the first die: a part period, too many, a cost it cannot pay (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 40 }),
        fc.integer({ min: 0, max: 40 }),
        (days, coin) => {
          const c = counting(lcgRng(days * 7 + coin));
          const p = decideDowntime(
            {
              who: "ana",
              with: [],
              activity: "drill",
              duration: `${days}d`,
              reason: null,
            },
            world("day", coin),
            ctx,
            c.rng,
          );
          const fine =
            days >= 1 && days <= MAX_DOWNTIME_PERIODS && coin >= days;
          expect(isRefusal(p)).toBe(!fine);
          if (isRefusal(p)) expect(c.draws()).toBe(0);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("bounds a counter's results for every period, not once (#209)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 1, max: 12 }),
        (below, days) => {
          const w = world("day", 1000);
          const ana = w.entities.get("ana") as Entity;
          const skill = MAX_COUNTER - below;
          w.entities.set("ana", {
            ...ana,
            header: {
              ...ana.header,
              counters: { ...ana.header.counters, skill },
            },
          });
          const p = decideDowntime(
            {
              who: "ana",
              with: [],
              activity: "drill",
              duration: `${days}d`,
              reason: null,
            },
            w,
            ctx,
            lcgRng(below * 13 + days),
          );
          expect(isRefusal(p) && p.code === "USAGE").toBe(days > below);
          expect(isRefusal(p) && p.code !== "USAGE").toBe(false);
        },
      ),
      { numRuns: 150 },
    );
  });
});
