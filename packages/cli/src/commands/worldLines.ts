import {
  ATLAS_PATH,
  CALENDAR_PATH,
  DEFAULT_PACK,
  defaultEngine,
  type Entity,
  eventContext,
  factHistory,
  GEOGRAPHY_PATH,
  gmMap,
  HISTORY_PATH,
  heldHistory,
  isModuleOn,
  knownSets,
  type Lens,
  MARKETS_PATH,
  mapSeen,
  minutesPerDay,
  PACK_PATH,
  packIssueText,
  parseEngine,
  parsePack,
  perceivePresent,
  placeOf,
  playerMap,
  readWorld,
  type SetWeather,
  standingAt,
  type ViewSpec,
  type WorldData,
  type WorldLineView,
  worldLine,
  worldLineView,
} from "@bardo/core";
import { Effect } from "effect";
import { bardoError } from "../errors.ts";
import { lensOf, lensSource } from "../lens.ts";
import type { Store } from "../store.ts";
import { calendarOf, sightLogFor } from "./shared.ts";

export const loadWorld = (
  store: Store,
  readFile: Store["read"] | Store["readRaw"],
  opts: { readonly history: boolean },
) =>
  Effect.gen(function* () {
    const config = yield* store.config;
    // A module that is off keeps its files, but nothing shows them: without the world module
    // Bardo names from its built-in pack and adds no world line, without the calendar the
    // clock reads Day N, HH:MM.
    const world = isModuleOn(config, "world");
    const calendar = isModuleOn(config, "calendar")
      ? yield* readFile(CALENDAR_PATH)
      : null;
    const pack = world ? yield* readFile(PACK_PATH) : null;
    const geography = world ? yield* readFile(GEOGRAPHY_PATH) : null;
    const atlas = world ? yield* readFile(ATLAS_PATH) : null;
    const markets = world ? yield* readFile(MARKETS_PATH) : null;
    const history =
      world && opts.history ? yield* readFile(HISTORY_PATH) : null;
    const read = readWorld(
      { pack, calendar, geography, markets, history, atlas },
      world ? config.world : undefined,
    );
    // while the world simulates its markets (the economy module on too), their prices follow their
    // stock (the engine state's); without the economy, markets keep their old news and prices
    if (!isModuleOn(config, "economy")) return read;
    const engine = parseEngine(yield* store.state) ?? defaultEngine;
    // simulation switched off again keeps the stock and rates it left, never the pack's anew
    if (
      !isModuleOn(config, "simulation") &&
      engine.sim?.stock === undefined &&
      engine.shifts === undefined
    )
      return read;
    return {
      ...read,
      world: { ...read.world, stock: engine.sim?.stock ?? {} },
    };
  });

export const worldLineText = (l: WorldLineView) =>
  `World at ${l.place.name}: ${[
    ...(l.weather
      ? [
          "travelPercent" in l.weather
            ? `${l.weather.text} (travel ${l.weather.travelPercent}%)`
            : l.weather.text,
        ]
      : []),
    ...(l.festival ? [`${l.festival} today`] : []),
    ...(l.prices?.length
      ? [`prices ${l.prices.map((p) => `${p.good} ${p.price}`).join(", ")}`]
      : []),
    ...(l.present.length
      ? [`here by routine: ${l.present.map((p) => p.name).join(", ")}`]
      : []),
  ].join("; ")}.`;

export const placesOf = (
  ids: readonly string[],
  standing: ReadonlyMap<string, Entity>,
) => [
  ...new Set(
    ids.flatMap((id) => {
      const e = standing.get(id);
      const at = e ? placeOf(e, standing) : null;
      return at ? [at] : [];
    }),
  ),
];

export const worldLinesAt = (
  w: { world: WorldData; broken: boolean },
  standing: ReadonlyMap<string, Entity>,
  places: readonly string[],
  minute: number,
  lens: Lens,
  set: readonly SetWeather[] | undefined,
  travel: boolean,
) =>
  w.broken || w.world.seed === null
    ? []
    : places.flatMap((p) => {
        const l = worldLine(w.world, standing, p, minute, set);
        return l ? [worldLineView(lens, l, travel)] : [];
      });

/**
 * The world pack the campaign's money and goods come from: its pack file, whether the world module
 * is on or not (a pack keeps its currencies with it off), else the built-in one. A pack file that
 * does not read is BAD_FILE, never a silent fall back to other currencies; `tolerant` falls back,
 * for a view that only formats a value.
 */
export const packOf = (store: Store, tolerant = false) =>
  Effect.gen(function* () {
    const text = yield* store.readRaw(PACK_PATH);
    const parsed = text === null ? null : parsePack(text);
    if (parsed === null) return DEFAULT_PACK;
    if (parsed.ok) return parsed.pack;
    if (tolerant) return DEFAULT_PACK;
    return yield* bardoError(
      "BAD_FILE",
      `${PACK_PATH} does not read (${packIssueText(parsed.issues)}), so its currencies are unknown.`,
      "Fix it by hand, then run bardo check.",
    );
  });

/**
 * The map a view knows, from its sight log and the sight of the present (playerView/map.ts
 * playerMap), or the GM's whole map: what `bardo map` shows, and what the PARTY_KNOWS refusals
 * of `hide` and `exit --gm` read for the party.
 */
export const viewMap = (store: Store, spec: ViewSpec) =>
  Effect.gen(function* () {
    const read = yield* lensSource(store, spec, { gm: "log" });
    const { lens, config, entities, claims } = yield* lensOf(read);
    const engine = parseEngine(yield* store.state) ?? defaultEngine;
    const { calendar } = yield* calendarOf(store);
    const standing = standingAt(entities, calendar, engine.clock);
    if (lens.kind === "gm")
      return { lens, config, map: gmMap({ config, entities: standing }) };
    const { events } = yield* store.logs;
    const log = yield* sightLogFor(store, lens, claims);
    const known = knownSets(
      {
        entities: standing,
        events: events.lines,
        log,
        context: eventContext(events.lines, claims),
        claims: claims,
      },
      lens,
    ).known;
    const present = perceivePresent(
      {
        config,
        entities: standing,
        claims,
        facts: factHistory(events.lines),
        held: heldHistory(events.lines),
        timing: { engine, minutesPerDay: minutesPerDay(calendar) },
      },
      lens,
    );
    return {
      lens,
      config,
      // folded from its sights, as its live claims see the hidden ways and places today
      map: mapSeen(
        playerMap(
          log,
          present,
          [...known].filter((id) => standing.get(id)?.header.kind === "place"),
        ),
        { entities: standing, claims },
        lens,
      ),
    };
  });
