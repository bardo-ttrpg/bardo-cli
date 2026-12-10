import {
  CHRONICLE_PATH,
  type Claim,
  currenciesOf,
  defaultEngine,
  eventContext,
  isModuleOn,
  knownSets,
  type Lens,
  parseEngine,
  type SimRecord,
  type SimWorld,
  sha256Hex,
  simTuning,
  simView,
} from "@bardo/core";
import { Effect } from "effect";
import { lensOf, lensSource } from "../lens.ts";
import type { Store } from "../store.ts";
import { checksEncounters, encounterWorld } from "./encounterLines.ts";
import { calendarOf, sightLogFor } from "./shared.ts";
import { loadWorld } from "./worldLines.ts";

export const SIMULATION = "simulation";

/**
 * What the world's ticks read (module simulation), or null while the module is off: the seed
 * (the world's, else one made from the campaign's name), the pack's tuning, the factions, the
 * markets (economy module, seeded world), the encounter tables (encounters module) and the
 * chronicle.
 */
export const simWorldOf = (store: Store) =>
  Effect.gen(function* () {
    const config = yield* store.config;
    if (!isModuleOn(config, SIMULATION)) return null;
    const { calendar } = yield* calendarOf(store);
    const w = yield* loadWorld(store, store.read, { history: false });
    const world = w.broken ? null : w.world;
    const pack = w.world.pack;
    const markets =
      isModuleOn(config, "economy") &&
      world !== null &&
      world.seed !== null &&
      world.markets?.length
        ? {
            pack,
            markets: world.markets,
            currencies: currenciesOf(pack)
              .slice(1)
              .map((c) => c.id),
          }
        : null;
    const seed =
      config.world?.seed ??
      sha256Hex(`bardo-world:${config.name}`).slice(0, 16);
    const named = yield* partyNamer(store);
    return {
      seed,
      tuning: simTuning(pack.simulation),
      calendar,
      factions: isModuleOn(config, "factions"),
      markets,
      encounters: (yield* checksEncounters(store))
        ? yield* encounterWorld(store)
        : null,
      chronicle: yield* store.read(CHRONICLE_PATH),
      named,
      // a deep world's polities work toward goals as factions do
      ...(isModuleOn(config, "factions") && world?.atlas
        ? {
            polities: world.atlas.polities.map((p) => ({
              id: p.id,
              name: p.name,
              regions:
                world.atlas?.regions.filter((r) => r.polity === p.id).length ??
                0,
            })),
            relations: world.atlas.relations,
          }
        : {}),
    } satisfies SimWorld;
  });

/** What the world did in an event, for the GM's reply alone ("While you were away"). */
export const simShown = (o: { readonly sim?: SimRecord }, lens: Lens) =>
  simView(o, lens);

/**
 * How the party knows what a rumour names: a place by the name the party's view shows (its
 * shown-as until learned; a secret place as none), a faction only when the party's view knows of
 * it (review m16 P2-3). Its sight log is read only when some GM faction clock could start a rumour.
 */
export const partyNamer = (store: Store) =>
  Effect.gen(function* () {
    const read = yield* lensSource(store, { kind: "party" });
    const { lens, entities, claims } = yield* lensOf(read);
    const st = yield* store.state;
    const engine = parseEngine(st) ?? defaultEngine;
    const factionNews = (engine.clocks ?? []).some(
      (c) => c.gm === true && c.faction !== undefined && c.toward !== undefined,
    );
    let known: ReadonlySet<string> = new Set();
    if (factionNews) {
      const log = yield* sightLogFor(store, lens, claims);
      const logs = yield* store.logs;
      known = knownSets(
        {
          entities,
          events: logs.events.lines,
          log,
          context: eventContext(logs.events.lines, claims as readonly Claim[]),
          claims: claims as readonly Claim[],
        },
        lens,
      ).known;
    }
    return (id: string): string | null => {
      const e = entities.get(id);
      if (!e) return null;
      if (e.header.kind === "faction")
        return known.has(id) ? lens.display(id).name : null;
      if (e.header.kind === "place" && e.header.hidden !== true)
        return lens.display(id).name;
      return null;
    };
  });
