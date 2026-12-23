import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { decideAdd } from "../src/commands/add.ts";
import { decideAdvance } from "../src/commands/advance.ts";
import { decidePlace } from "../src/commands/create.ts";
import { decideFightStart } from "../src/commands/fight.ts";
import { recapSources } from "../src/commands/recap.ts";
import { decideRoll, type RuleLookup } from "../src/commands/roll.ts";
import { sceneView } from "../src/commands/scene.ts";
import { decideSet } from "../src/commands/set.ts";
import { statsOf } from "../src/commands/stats.ts";
import { rateOf } from "../src/economy/trade.ts";
import { parseEntityFile, validKey } from "../src/entity/entityFile.ts";
import { isRefusal } from "../src/errors.ts";
import { secretStats } from "../src/fight/status.ts";
import { tally } from "../src/fight/tally.ts";
import type { Seen } from "../src/knowledge/beliefs.ts";
import type { EventLine } from "../src/log/events.ts";
import { parseAdvancement } from "../src/rules/growth.ts";
import { approveRuleText, parseRuleFile, ruleHash } from "../src/rules/rule.ts";
import { eventContext } from "../src/sight/history.ts";
import { decideOverrule } from "../src/sim/overrule.ts";
import { rateResults, ratesTick } from "../src/sim/rates.ts";
import { offOf } from "../src/sim/stock.ts";
import type { SimWorld, Tick } from "../src/sim/tick.ts";
import { defaultEngine } from "../src/state.ts";
import { lowWarning } from "../src/travel/supplies.ts";
import { makeLens } from "../src/views/lens.ts";
import { peopleName } from "../src/world/pack.ts";
import { DEFAULT_PACK } from "../src/world/packs.ts";
import type { CommitContext, Entity } from "../src/world.ts";
import { written } from "./helpers.ts";

const INHERITED = Object.getOwnPropertyNames(Object.prototype).filter(validKey);

const ctx = {
  seq: 1,
  ts: "2026-11-18T10:00:00.000Z",
  today: "2026-11-18",
  secret: () => "",
  minute: 0,
};
const hero = (extra = ""): Entity => ({
  path: "characters/hero.md",
  header: parseEntityFile(
    `---\nbardo: character\nid: hero\nname: "Hero"\n${extra}---\n`,
  ).header as Entity["header"],
  body: "",
});

describe("a key every plain object inherits is a key like any other (#186)", () => {
  it("is among the keys the grammar lets through", () => {
    expect(INHERITED).toContain("constructor");
  });
  it("add takes it as a fact a rule typed", () => {
    for (const key of INHERITED) {
      const r = decideAdd(
        { kind: "npc", name: "Hollis", typedFacts: { [key]: 1 } },
        { config: defaultConfig("T"), entities: new Map(), paths: new Set() },
        ctx,
      );
      expect(isRefusal(r), key).toBe(false);
    }
  });
  it("add takes it as a fact", () => {
    for (const key of INHERITED) {
      const r = decideAdd(
        { kind: "npc", name: "Hollis", facts: [`${key}=1`] },
        { config: defaultConfig("T"), entities: new Map(), paths: new Set() },
        ctx,
      );
      expect(isRefusal(r)).toBe(false);
    }
  });
  it("add still refuses a key given twice", () => {
    const r = decideAdd(
      {
        kind: "npc",
        name: "Hollis",
        facts: ["constructor=1", "constructor=2"],
      },
      { config: defaultConfig("T"), entities: new Map(), paths: new Set() },
      ctx,
    );
    expect(isRefusal(r) && r.code).toBe("USAGE");
  });
  it("set takes it", () => {
    const e = hero();
    for (const key of INHERITED) {
      const r = decideSet(
        {
          id: "hero",
          assign: [`${key}=1`],
          secret: false,
          unset: [],
          reveal: [],
          gm: true,
          reason: null,
        },
        { entity: e, entities: new Map([["hero", e]]) },
        ctx,
      );
      expect(isRefusal(r)).toBe(false);
    }
  });
  it("a stat of that name is unknown, not not-a-number", () => {
    fc.assert(
      fc.property(fc.constantFrom(...INHERITED), (key) => {
        const r = statsOf([key], hero());
        expect(isRefusal(r) && r.code).toBe("UNKNOWN_STAT");
      }),
    );
  });
  it("a stat of that name is read when the entity has it", () => {
    expect(
      statsOf(["constructor"], hero("facts:\n  constructor: 3\n")),
    ).toEqual({
      constructor: 3,
    });
  });
  it("a secret of that name is no secret stat unless a number stands under it", () => {
    expect(secretStats(hero("secret:\n  constructor: 3\n"))).toEqual([]);
  });

  describe("a fact or counter read by a key the user named", () => {
    const at = (extra: string, kind = "character"): Entity => ({
      ...hero(extra),
      header: parseEntityFile(
        `---\nbardo: ${kind}\nid: hero\nname: "Hero"\nat: yard\n${extra}---\n`,
      ).header as Entity["header"],
    });
    const cctx: CommitContext = { ...ctx, seq: 5 };
    const event = (seq: number, data: Record<string, unknown>): EventLine => ({
      v: 1,
      seq,
      id: `ev-${seq}`,
      ts: "t",
      minute: 0,
      command: "create",
      summary: "create",
      data,
      files: [],
      rolls: [],
      undoes: null,
      undoable: true,
    });
    const beliefs = { facts: new Map(), claims: [] };

    it("create's assign moves a rolled stat of that name", () => {
      const e = at("facts:\n  grit: 9\n");
      const r = decidePlace(
        { id: "hero", assign: ["constructor=9", "grit=12"] },
        {
          entities: new Map([["hero", e]]),
          events: [
            event(1, {
              action: "make",
              id: "hero",
              placeable: true,
              stats: [
                { name: "constructor", value: 12, roll: "3d6" },
                { name: "grit", value: 9, roll: "3d6" },
              ],
            }),
          ],
          party: ["hero"],
          beliefs,
        },
        cctx,
      );
      expect(isRefusal(r)).toBe(false);
      if (isRefusal(r)) return;
      expect(r.output.factChanges).toEqual([
        { factKey: "constructor", factBefore: null, factAfter: 9 },
        { factKey: "grit", factBefore: 9, factAfter: 12 },
      ]);
    });

    const rolled = (extra: string, expectCode: string | null) => {
      const text = approveRuleText(
        `---\nbardo: rule\nid: strike\nstatus: draft\nroll: d20\ntie: stalemate\nbands:\n  - 15+: hit\n  - -14: miss\neffects:\n  - hit: self constructor -1\n---\n\n# Strike\n`,
      );
      const parse = parseRuleFile(text);
      const e = at(extra);
      const r = decideRoll(
        { expr: null, who: "hero", reason: "a swing", check: "strike" },
        {
          roller: e,
          opponent: null,
          target: null,
          rule: () => ({ text, parse }) as RuleLookup,
          recorded: new Set([`strike:${ruleHash(text)}`]),
          effects: {
            engine: defaultEngine,
            combatOn: false,
            defeat: null,
            minutesPerDay: 1440,
            entities: new Map([["hero", e]]),
            calendar: null,
          },
        },
        cctx,
        { int: () => 19 },
      );
      expect(isRefusal(r) ? r.code : null).toBe(expectCode);
      return r;
    };
    it("effects' band counters apply to one that is there and refuse one that is not", () => {
      const r = rolled("counters:\n  constructor: 2\n", null);
      if (isRefusal(r)) return;
      const w = r.changes.find((c) => c.path === "characters/hero.md");
      expect(parseEntityFile(written(w)).header?.counters.constructor).toBe(1);
      rolled("counters:\n  hp: 2\n", "UNKNOWN_COUNTER");
    });

    it("recap's believed facts never make a fact of that name believed as a function", () => {
      for (const key of INHERITED) {
        const e = at(`facts:\n  ${key}: 3\n`);
        const history = new Map<string, readonly Seen[]>([
          [
            `hero#${key}`,
            [{ seq: 2, before: null, after: 3, witnesses: ["gm"] }],
          ],
        ]);
        const lens = makeLens(
          { kind: "party" },
          {
            config: { ...defaultConfig("T"), party: ["hero"] },
            entities: new Map([["hero", e]]),
            claims: [],
          },
        );
        const s = recapSources(
          {
            threads: [],
            clues: [],
            quests: [],
            entities: new Map([["hero", e]]),
            known: new Set(["hero"]),
            events: [],
            context: eventContext([], []),
            claims: [],
            facts: history,
            schedule: [],
            sessions: [],
          },
          lens,
        );
        expect(s.party.join("\n"), key).not.toContain("function");
        expect(s.terms, key).toContain("3");
      }
    });

    it("scene's believed sheet says null where the character believes no such fact", () => {
      for (const key of INHERITED) {
        const e = at(`facts:\n  ${key}: 3\n`);
        const entities = new Map([["hero", e]]);
        const config = { ...defaultConfig("T"), party: ["hero"] };
        const lens = makeLens(
          { kind: "character", id: "hero", gm: true },
          { config, entities, claims: [] },
        );
        const view = sceneView(
          {
            config,
            entities,
            claims: [],
            facts: new Map<string, readonly Seen[]>([
              [
                `hero#${key}`,
                [{ seq: 2, before: null, after: 3, witnesses: ["gm"] }],
              ],
            ]),
          },
          lens,
        );
        expect(JSON.stringify(view), key).toContain(`"${key}":null`);
      }
    });

    it("fight does not take someone out for a defeat counter they do not hold", () => {
      for (const key of INHERITED) {
        const e = at("counters:\n  hp: 5\n", "npc");
        const config = {
          ...defaultConfig("T"),
          modules: ["combat"],
          combat: { rule: "none", round: "30s", defeat: `${key}<=0` },
        };
        const r = decideFightStart(
          { ids: ["hero"], order: null, initiative: null },
          { config, entities: new Map([["hero", e]]) },
          { ...cctx, state: defaultEngine, minute: 0 },
          { int: () => 0 },
        );
        expect(isRefusal(r) && r.code, key).not.toBe("ALREADY_DEFEATED");
      }
    });

    it("supplies name a counter of that name as 0 when the stock has none", () => {
      const w = lowWarning(
        {
          id: "food",
          stock: "pack",
          spend: [{ counter: "constructor", n: 1 }],
          low: 5,
        },
        {},
        "Pack",
        true,
      );
      expect(w?.message).toContain("constructor 0,");
    });

    it("advance changes a stat of that name from 0 when the character has none", () => {
      const p = parseAdvancement(
        "---\nbardo: advancement\nid: g\nlevels:\n  - 2 at 5: stat constructor +1\n---\n",
      );
      expect(p.ok).toBe(true);
      if (!p.ok) return;
      const e = at("counters:\n  xp: 5\n");
      const r = decideAdvance(
        { id: "hero", reason: null },
        {
          entity: e,
          rule: p.rule,
          party: ["hero"],
          entities: new Map([["hero", e]]),
          beliefs,
        },
        cctx,
      );
      expect(isRefusal(r) ? r.code : null).toBeNull();
      if (isRefusal(r)) return;
      const w = r.changes[0];
      expect(parseEntityFile(written(w)).header?.facts.constructor).toBe(1);
    });
  });

  describe("a band, currency, market or good named by the user (grammar: bands.ts LABEL, currency.ts CURRENCY_ID, sim/state.ts GOOD)", () => {
    it("a fight's tally counts a band of that name", () => {
      expect(tally([{ band: "constructor" }, { band: "constructor" }])).toEqual(
        {
          checks: 2,
          bands: { constructor: 2 },
          plain: 0,
        },
      );
    });

    it("a currency of that name starts with no shift", () => {
      const markets = {
        currencies: ["constructor"],
      } as unknown as SimWorld["markets"];
      const t = {
        w: { markets, tuning: { rateDrift: 100, rateCap: 500 } },
        days: 1,
        dice: { for: () => ({ d100: () => 100 }) },
        shifts: {} as Record<string, number>,
      } as unknown as Tick;
      ratesTick(t);
      expect(t.shifts).toEqual({ constructor: 100 });
      const w = { markets } as SimWorld;
      expect(rateResults({}, {}, w)).toEqual([]);
    });

    it("a currency of that name is at the pack's rate when nothing shifted it", () => {
      expect(
        rateOf(
          DEFAULT_PACK,
          { ...defaultEngine, shifts: { ring: 5 } },
          "constructor",
        ),
      ).toEqual([1, 1]);
    });

    it("a market and a good of any name hold no stock until some is kept", () => {
      for (const market of [...INHERITED, "inn"])
        for (const good of [...INHERITED, "name", "length"]) {
          expect(offOf({}, market, good), `${market} ${good}`).toBe(0);
          expect(offOf({ [market]: {} }, market, good)).toBe(0);
          expect(offOf({ [market]: { [good]: 4 } }, market, good)).toBe(4);
        }
    });

    it("overrule takes back a rate drift and a stock change of those names from a state without them", () => {
      const result = (id: string, change: unknown) => ({
        id,
        day: 0,
        kind: "rate",
        text: "x",
        changes: [change],
      });
      const event = (id: string, change: unknown): EventLine => ({
        v: 1,
        seq: 1,
        id: "ev-1",
        ts: "t",
        minute: 0,
        command: "time",
        summary: "",
        data: { action: "advance", sim: { results: [result(id, change)] } },
        files: [],
        rolls: [],
        undoes: null,
        undoable: true,
      });
      const world = (e: EventLine) => ({
        events: [e],
        entities: new Map<string, Entity>(),
        party: [],
        calendar: null,
        chronicle: null,
      });
      const c = { ...ctx, seq: 2, state: defaultEngine };
      const rate = decideOverrule(
        { id: "w1-1", reason: "no" },
        world(event("w1-1", { kind: "rate", currency: "constructor", by: 20 })),
        c,
      );
      expect(isRefusal(rate) ? rate.code : rate.state?.shifts).toEqual({
        constructor: -20,
      });
      const stock = decideOverrule(
        { id: "w1-1", reason: "no" },
        world(
          event("w1-1", {
            kind: "stock",
            market: "constructor",
            good: "length",
            by: 3,
          }),
        ),
        c,
      );
      expect(isRefusal(stock) ? stock.message : "taken back").toBe(
        "Nothing w1-1 changed still stands as it left it.",
      );
    });
  });
});

describe("a people a world pack names (#186)", () => {
  it("is found by its own key alone, so an inherited one names no people", () => {
    const pack = { peoples: { hill: { name: "Hill folk" } } } as never;
    expect(peopleName(pack, "hill")).toBe("Hill folk");
    for (const key of INHERITED)
      expect(peopleName(pack, key), key).toBeUndefined();
  });
});
