import {
  bardoWrote,
  type Claim,
  defaultEngine,
  EMPTY_ATLAS,
  eventContext,
  factHistory,
  isModuleOn,
  isRefusal,
  knownSets,
  PLAY_SESSIONS_DIR,
  PLAYERS_PATH,
  type PlaySession,
  parseEngine,
  parsePlaySession,
  playersNow,
  realmNames,
  recapChecker,
  recapSources,
  refuse,
  spotlightOf,
  standingAt,
  type ViewSpec,
} from "@bardo/core";
import { Effect } from "effect";
import { fromRefusal } from "../errors.ts";
import { viewLens } from "../lens.ts";
import type { Store } from "../store.ts";
import { calendarOf, partySightLog } from "./shared.ts";
import { cluesOf, questsOf, threadsOf } from "./storyFiles.ts";
import { loadWorld } from "./worldLines.ts";
/** The campaign's play sessions, by number. */
export const sessionsOf = (store: Store) =>
  Effect.gen(function* () {
    const out: PlaySession[] = [];
    for (const name of yield* store.listMarkdown(PLAY_SESSIONS_DIR)) {
      const path = `${PLAY_SESSIONS_DIR}/${name}`;
      const text = yield* store.read(path);
      if (text === null) continue;
      const p = parsePlaySession(text);
      if (!p.ok)
        return yield* fromRefusal(
          refuse(
            "BAD_FILE",
            `${path} cannot be read (${p.issues.join(", ")}).`,
            "Fix it by hand, then run bardo check.",
          ),
        );
      out.push(p.value);
    }
    return out.sort((a, b) => a.no - b.no);
  });

/**
 * The recap leak check (core recapChecker): the GM's texts, what the party may see, and the party
 * lens, all from the files and the log.
 */
export const leakCheck = (store: Store, spec: ViewSpec = { kind: "party" }) =>
  Effect.gen(function* () {
    const { lens, claims, entities } = yield* viewLens(
      store,
      spec,
      "fail-closed",
    );
    const { events } = yield* store.logs;
    const { calendar } = yield* calendarOf(store);
    const engine = parseEngine(yield* store.state) ?? defaultEngine;
    const party = claims as readonly Claim[];
    const context = eventContext(events.lines, party);
    const { known, nameOnly } = knownSets(
      {
        entities: standingAt(entities, calendar, engine.clock),
        events: events.lines,
        context,
        claims: party,
      },
      lens,
    );
    const sources = recapSources(
      {
        threads: yield* threadsOf(store),
        clues: yield* cluesOf(store),
        quests: yield* questsOf(store),
        entities,
        known,
        nameOnly,
        events: events.lines,
        context,
        claims: party,
        facts: factHistory(events.lines),
        // a clock's name is the party's when the clock is public, the GM's when it is a GM clock
        schedule: [
          ...engine.schedule.pending,
          ...(engine.clocks ?? []).map((c) => ({
            gm: c.gm === true,
            text: c.name,
          })),
        ],
        sessions: yield* sessionsOf(store),
        puzzles: engine.puzzles ?? [],
        realm: realmNames(
          (yield* loadWorld(store, store.readRaw, { history: false })).world
            .atlas ?? EMPTY_ATLAS,
        ),
      },
      lens,
    );
    return recapChecker(sources, lens);
  });

/** The spotlight this session, from the party's sight log alone. */
export const spotlightNow = (store: Store) =>
  Effect.gen(function* () {
    const players = yield* playersOf(store);
    const sessions = yield* sessionsOf(store);
    const running = sessions.find((s) => s.end === null);
    const since = running?.start ?? sessions.at(-1)?.start ?? 0;
    return spotlightOf(yield* partySightLog(store), players, since);
  });

/** The players at the table, from their file (none without one). */
export const playersOf = (store: Store) =>
  Effect.gen(function* () {
    const text = yield* store.read(PLAYERS_PATH);
    const { events } = yield* store.logs;
    const now = playersNow(text, bardoWrote(events.lines, PLAYERS_PATH));
    if (isRefusal(now)) return yield* fromRefusal(now);
    return now;
  });

/**
 * A line telling the GM to seat a character made in play, when the players module is on, players are
 * seated and none plays it. A hint only: a players file that cannot be read gives no line.
 */
export const unseatedLines = (store: Store, id: string) =>
  Effect.gen(function* () {
    if (!isModuleOn(yield* store.config, "players")) return [];
    const players = yield* playersOf(store);
    return players.length === 0 || players.some((p) => p.plays.includes(id))
      ? []
      : [
          `No player plays ${id} yet: bardo player add "<name>" --plays ${id} for a new player; for one already seated, bardo player remove "<name>", then bardo player add "<name>" --plays <all their characters>.`,
        ];
  }).pipe(Effect.catchCause(() => Effect.succeed([] as string[])));
