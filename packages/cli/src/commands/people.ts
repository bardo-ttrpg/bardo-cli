import {
  believedFacts,
  bondsIn,
  bondText,
  defaultEngine,
  type ErrorCode,
  eventContext,
  factHistory,
  hiddenFactions,
  KIND_OR_PLACE,
  knownSets,
  membershipsIn,
  PARTY_KEY,
  parseEngine,
  type SceneBond,
  seenBondFacts,
  sightLogOf,
  standingAt,
  type ViewSpec,
} from "@bardo/core";
import { Effect } from "effect";
import type { BardoError } from "../errors.ts";
import { viewLens } from "../lens.ts";
import type { Store } from "../store.ts";
import { calendarOf } from "./shared.ts";

/**
 * What a view believes of people and factions: each holder's bonds and memberships (the truth in
 * the GM's view; else the fold of its sight log over what was first made: playerView/bondView.ts),
 * the entities it knows of, and how it names them. While the factions module is off, factions
 * and every bond and membership toward one are hidden.
 */
export const peopleView = (store: Store, spec: ViewSpec) =>
  Effect.gen(function* () {
    const { lens, claims } = yield* viewLens(store, spec, "fail-closed");
    const config = yield* store.config;
    const { map } = yield* store.entities;
    const { events, dice } = yield* store.logs;
    const { calendar } = yield* calendarOf(store);
    const engine = parseEngine(yield* store.state) ?? defaultEngine;
    const gm = lens.kind === "gm";
    const hide = hiddenFactions(config, map);
    const history = factHistory(events.lines);
    const log = gm
      ? []
      : sightLogOf(lens, {
          events: events.lines,
          dice: dice.lines,
          claims: claims,
        });
    const known = gm
      ? new Set(map.keys())
      : knownSets(
          {
            entities: standingAt(map, calendar, engine.clock),
            events: events.lines,
            log,
            context: eventContext(events.lines, claims),
            claims: claims,
          },
          lens,
        ).known;
    // a faction is there for a player view once it has heard of it, as faction show reads it: one
    // it never heard of reads as an id nothing has, named by the id the GM typed
    const knowsOf = (id: string) =>
      map.has(id) &&
      (gm || map.get(id)?.header.kind !== "faction" || known.has(id));
    const facts = (id: string) => {
      const e = map.get(id);
      if (e === undefined || hide.has(id)) return {};
      return gm
        ? e.header.facts
        : seenBondFacts(log, id, believedFacts(e, [], history, []));
    };
    return {
      lens,
      claims: claims,
      config,
      entities: map,
      gm,
      hide,
      known,
      knowsOf,
      /** Whether the view knows of the entity at all: the party's, only what `knownSets` lists. */
      meets: (id: string) => gm || known.has(id),
      /** A known faction, or none while the module is off. */
      factions: [...map.values()]
        .filter(
          (e) =>
            e.header.kind === "faction" &&
            !hide.has(e.header.id) &&
            knowsOf(e.header.id),
        )
        .sort((a, b) => (a.header.id < b.header.id ? -1 : 1)),
      bondsOf: (id: string) => bondsIn(facts(id), config.party, hide),
      membershipsOf: (id: string) => membershipsIn(facts(id), hide),
      name: (id: string) =>
        id === PARTY_KEY
          ? "the party"
          : map.has(id) && !knowsOf(id)
            ? id
            : lens.display(id).name,
    };
  });
export type PeopleView = Effect.Success<ReturnType<typeof peopleView>>;

/**
 * The entities a party reply must treat as ids nothing has (core's `veil`): the ones the party
 * has not met or found, as scene and `knownSets` list them. None in the GM's reply.
 */
export const unmetOf = (store: Store, gm: boolean) =>
  gm
    ? Effect.succeed<ReadonlySet<string>>(new Set())
    : Effect.map(
        peopleView(store, { kind: "party" }),
        ({ entities, known }): ReadonlySet<string> =>
          new Set([...entities.keys()].filter((id) => !known.has(id))),
      );

/**
 * Runs `attempt` as the party's reply: first with no unmet entity (the common case reads nothing
 * more); when it fails as a refusal that may tell a hidden thing from a miss, again with the ones
 * the party has not met, which the decider then reads as ids nothing has (core's `veil`). The GM's
 * reply (`gm`) is never veiled.
 */
export const veiled = <A, R>(
  store: Store,
  gm: boolean,
  attempt: (unmet: ReadonlySet<string>) => Effect.Effect<A, BardoError, R>,
  /** The command's own refusals that tell a hidden id too (core's `veil` takes the same). */
  also: readonly ErrorCode[] = [],
) =>
  attempt(new Set()).pipe(
    Effect.catchIf(
      (e) =>
        !gm &&
        (KIND_OR_PLACE.has(e.code) ||
          e.code === "TOO_LARGE" ||
          also.includes(e.code)),
      (e) =>
        Effect.flatMap(
          // a miss needs no view of what is unmet to be refused as it is
          e.code.startsWith("UNKNOWN_")
            ? Effect.catch(unmetOf(store, gm), () =>
                Effect.succeed<ReadonlySet<string>>(new Set()),
              )
            : unmetOf(store, gm),
          (unmet) => (unmet.size === 0 ? Effect.fail(e) : attempt(unmet)),
        ),
    ),
  );

/** Bonds as one line: `wary of Hollis (owes him 30 coins); friendly to the party`. */
export const bondsLine = (bonds: readonly SceneBond[]) =>
  bonds
    .map((b) =>
      bondText(
        {
          toward: b.toward,
          attitude: b.attitude,
          ...(b.note === undefined ? {} : { note: b.note }),
        },
        () => b.towardName,
      ),
    )
    .join("; ");
