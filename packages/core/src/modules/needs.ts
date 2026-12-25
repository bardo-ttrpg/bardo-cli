/**
 * What a module still needs before it works, what has gone stale while it was off, and what
 * switching it off leaves no command able to reach. Pure: the CLI reads the facts.
 */
import {
  type CampaignConfig,
  combatChoice,
  combatSettings,
} from "../campaign/config.ts";
import { currencyOfKey } from "../economy/currency.ts";
import { BROKEN, DURABILITY, DURABILITY_MAX } from "../entity/inventory.ts";
import type { EventLine } from "../log/events.ts";
import { undoneSeqs } from "../log/events.ts";
import type { EngineState } from "../state.ts";
import type { Quest } from "../story/quests.ts";
import type { Entity } from "../world.ts";
import { modulesOn } from "./enabled.ts";

export interface NeedsFacts {
  readonly calendarFile: boolean;
  /** rules/world/pack.json: without one, money is Bardo's default coins. */
  readonly packFile: boolean;
  /** An encounter table, the GM's too; null where the reply may not tell (a GM-only table). */
  readonly encounterTables: boolean | null;
  /** A downtime activity rule in rules/. */
  readonly activityRule: boolean;
  readonly players: boolean;
}

/** One line per thing a module among `ids` that is on still needs, with the command that gives it. */
export function stillNeeded(
  config: CampaignConfig,
  facts: NeedsFacts,
  ids: readonly string[] = modulesOn(config),
): string[] {
  const on = new Set(modulesOn(config));
  const out: string[] = [];
  const need = (id: string, text: string) => {
    if (on.has(id) && ids.includes(id)) out.push(`${id}: needs ${text}`);
  };
  const seeded = on.has("world") && config.world?.seed !== undefined;
  if (!facts.calendarFile)
    need(
      "calendar",
      "rules/world/calendar.md (bardo world seed, or bardo rules put calendar)",
    );
  if (combatChoice(config).kind === "unset")
    need(
      "combat",
      `a combat rule (bardo fight settings --rule <check|none>${combatSettings(config).defeat ? "" : ", and --defeat for when one is out"})`,
    );
  if (!facts.packFile)
    need(
      "economy",
      "the setting's currencies (a world pack; Bardo's default coins until then)",
    );
  if (facts.encounterTables === false)
    need("encounters", "an encounter table (bardo encounter add)");
  if (!facts.activityRule)
    need("downtime", "an activity rule (bardo rules put activity)");
  if (!facts.players) need("players", "who plays (bardo player add)");
  if (!seeded)
    need("simulation", "a seeded world (module world, bardo world seed)");
  return out;
}

/** The minute `module off` or the modules answer last switched the module off; else null. */
export function switchedOffAt(
  events: readonly EventLine[],
  id: string,
): number | null {
  const undone = undoneSeqs(events);
  const off = events.findLast((e) => {
    const ids =
      e.command === "setup"
        ? e.data.switchedOff
        : e.command === "module" && e.data.action === "off"
          ? e.data.modules
          : null;
    return (
      e.undoes === null &&
      !undone.has(e.seq) &&
      Array.isArray(ids) &&
      ids.includes(id)
    );
  });
  return off?.minute ?? null;
}

export interface SwitchedState {
  readonly entities: ReadonlyMap<string, Entity>;
  readonly engine: EngineState;
  readonly quests: readonly Quest[];
  readonly events: readonly EventLine[];
  readonly minutesPerDay: number;
}

const sorted = (entities: ReadonlyMap<string, Entity>) =>
  [...entities.values()].sort((a, b) => (a.header.id < b.header.id ? -1 : 1));

/** What went wrong while a module among `ids` was off (nothing is changed: the GM decides). */
export function staleState(ids: readonly string[], s: SwitchedState): string[] {
  const out: string[] = [];
  if (ids.includes("items"))
    for (const { header: h } of sorted(s.entities)) {
      const d = h.counters[DURABILITY];
      if (h.kind !== "thing" || d === undefined) continue;
      const max = h.counters[DURABILITY_MAX];
      if (d < 0 || (max !== undefined && d > max))
        out.push(
          `items: ${h.id} has durability ${d}${max === undefined ? "" : ` of ${max}`}; set it with bardo counter ${h.id} durability =<n>`,
        );
      else if ((d === 0) !== h.conditions.includes(BROKEN))
        out.push(
          `items: ${h.id} has durability ${d} and is ${d === 0 ? "not " : ""}broken (bardo condition ${h.id} ${d === 0 ? "add" : "remove"} ${BROKEN})`,
        );
    }
  if (ids.includes("economy"))
    for (const { header: h } of sorted(s.entities))
      for (const [key, v] of Object.entries(h.counters))
        if (currencyOfKey(key) !== null && v < 0)
          out.push(`economy: ${h.id} has a negative purse (${key} ${v})`);
  if (ids.includes("puzzles"))
    for (const p of s.engine.puzzles ?? []) {
      const step = p.quest
        ? s.quests.find((q) => q.id === p.quest?.id)?.steps[p.quest.step - 1]
        : undefined;
      if (!p.solved && step?.done)
        out.push(
          `puzzles: ${p.id} is still open, though the quest step it completes is done (bardo puzzle solve ${p.id})`,
        );
    }
  if (ids.includes("simulation")) {
    const off = switchedOffAt(s.events, "simulation");
    const days =
      off === null ? 0 : Math.floor((s.engine.clock - off) / s.minutesPerDay);
    if (days > 0)
      out.push(
        `simulation: ${days} day(s) were not simulated, and are not made up: the world moves again from now`,
      );
  }
  return out;
}

/** What a module among `ids` leaves no command able to change while it is off. */
export function leftStranded(
  ids: readonly string[],
  s: SwitchedState,
): string[] {
  const out: string[] = [];
  const all = [...s.entities.values()];
  if (ids.includes("exploration")) {
    const ways = all.reduce(
      (n, e) => n + e.header.exits.filter((x) => x.hidden).length,
      0,
    );
    const places = all.filter(
      (e) => e.header.kind === "place" && e.header.hidden,
    ).length;
    if (ways + places)
      out.push(
        `exploration: ${ways} hidden way(s) and ${places} secret place(s) cannot be revealed while it is off`,
      );
    if (s.engine.weather?.length)
      out.push("exploration: a weather you set stays until it is on again");
  }
  if (ids.includes("world")) {
    const n = all.filter((e) => e.header.routine !== undefined).length;
    if (n)
      out.push(
        `world: ${n} NPC routine(s) keep running and cannot be changed or paused`,
      );
  }
  if (ids.includes("puzzles")) {
    const n = (s.engine.puzzles ?? []).filter((p) => !p.solved).length;
    if (n) out.push(`puzzles: ${n} puzzle(s) stay open`);
  }
  return out;
}
