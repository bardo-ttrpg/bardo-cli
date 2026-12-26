import {
  decideMove,
  decideTravel,
  digestLines,
  type EncounterView,
  isModuleOn,
  type Lens,
  legChecks,
  type MoveView,
  moveView,
  Namer,
  PARTY_VIEWER,
  type Plan,
  type Refusal,
  readLine,
  type SimView,
  seenMoveReply,
  storedSight,
  type TravelOutput,
  type TravelView,
  travelView,
  veil,
  type WithEncounters,
  type WithSim,
  withEncounters,
  withoutEncounters,
  withPuzzleMeetings,
} from "@bardo/core";
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import type { Store } from "../store.ts";
import {
  checksEncounters,
  encounterLines,
  encountersShown,
  encounterWorld,
} from "./encounterLines.ts";
import { veiled } from "./people.ts";
import {
  beliefsBefore,
  calendarOf,
  cryptoRng,
  guarded,
  isUnseen,
  opt,
  partySightOf,
  type Shown,
  seenFiredIn,
  splitList,
  type Ticks,
  tickLinesIn,
  type UnseenReply,
  unseenText,
  waitsForSetup,
  withTicks,
} from "./shared.ts";
import { simShown, simWorldOf } from "./simLines.ts";
import { legWords, travelWorld } from "./supplies.ts";
import { clockGmReplyFlag, endedLines, firedLines } from "./timeLines.ts";

const moversArg = Argument.String("ids").pipe(
  Argument.withDescription("Who moves: character or NPC ids"),
  Argument.atLeast(1),
);
const toFlag = Flag.String("to").pipe(
  Flag.withDescription("The place they go to (an id)"),
);

/**
 * A move's or journey's reply in the party's view, when the party did not see it in full (no
 * party member went on it): only the line the party read of it (`Hollis leaves.`, time passing),
 * never where anyone went, by what way, or why (docs/perception.md, "Replies"). Null: the party
 * saw it in full, or the view is the GM's, and the reply is the whole move.
 */
const unseenMove = (
  lens: Lens,
  store: Store,
  r: {
    readonly seq: number;
    readonly plan: {
      readonly output: { readonly clock: { readonly text: string } };
    };
  },
) =>
  Effect.gen(function* () {
    if (lens.kind === "gm") return null;
    const reply = seenMoveReply(
      yield* partySightOf(store, r.seq),
      Namer.of(lens),
    );
    if (reply.full) return null;
    return {
      seen: false,
      line: reply.line,
      clock: r.plan.output.clock,
    } satisfies UnseenReply;
  });

/**
 * The puzzles the party came upon by this move or journey (module puzzles), from its sight of the
 * event alone: what lets the GM narrate them without asking.
 */
const puzzlesMetIn = (
  store: Store,
  party: readonly string[],
  seq: number,
  lens: Lens,
) =>
  Effect.gen(function* () {
    const { events } = yield* store.logs;
    const e = events.lines.find((x) => x.seq === seq);
    const sight = e ? storedSight(e, PARTY_VIEWER, party) : null;
    const met = (sight?.facts ?? []).flatMap((f) =>
      f.holder.startsWith("puzzle:") &&
      f.key === "text" &&
      typeof f.after === "string"
        ? [
            {
              puzzleId: f.holder.slice("puzzle:".length),
              puzzleText: readLine(f.after, Namer.of(lens)),
            },
          ]
        : [],
    );
    return met.length ? { puzzlesMet: met } : {};
  });

type PuzzlesMet = {
  readonly puzzlesMet?: readonly { puzzleId: string; puzzleText: string }[];
};

/** The reply's lines for the puzzles the party came upon. */
const puzzleLines = (d: {
  readonly puzzlesMet?: readonly { puzzleId: string; puzzleText: string }[];
}) =>
  (d.puzzlesMet ?? []).map(
    (p) => `A puzzle here (${p.puzzleId}): ${p.puzzleText}`,
  );

/**
 * A thing given as the place reads as an id nothing has; the other refusals keep the rule for an
 * NPC the party does not see (a refusal naming only who, no exit straight to where it stands).
 */
const MOVE_VEILED = ["NOT_A_PLACE"] as const;

export const move = Command.make(
  "move",
  {
    ids: moversArg,
    to: toFlag,
    force: Flag.Boolean("force").pipe(
      Flag.withDescription(
        "Skip the exit check (a teleport, story fiat); needs --reason; takes no time",
      ),
      Flag.withDefault(false),
    ),
    reason: Flag.String("reason").pipe(
      Flag.withDescription("Why (required with --force)"),
      Flag.optional,
    ),
    gmReply: clockGmReplyFlag,
  },
  (input) =>
    guarded(input.gmReply, (view) =>
      Effect.gen(function* () {
        const { store, lens } = yield* view;
        yield* waitsForSetup(store, "move");
        const config = yield* store.config;
        const { map } = yield* store.entities;
        const { calendar, warnings } = yield* calendarOf(store);
        const explore = yield* travelWorld(store);
        const sim = yield* simWorldOf(store);
        const puzzles = isModuleOn(config, "puzzles");
        const r = yield* veiled(store, lens.kind === "gm", (unmet) =>
          store.commitWitnessed(({ ctx, session, knowledge }) => {
            const p = veil(
              (entities) =>
                decideMove(
                  {
                    ids: splitList(input.ids),
                    to: input.to,
                    force: input.force,
                    reason: opt(input.reason),
                  },
                  {
                    config,
                    entities,
                    calendar,
                    knowledge,
                    session,
                    display: (id) => lens.display(id),
                    gmView: lens.kind === "gm",
                    ...explore,
                    sim,
                  },
                  ctx,
                ),
              map,
              unmet,
              [],
              MOVE_VEILED,
            );
            // the party characters who arrive come upon the puzzles there (module puzzles)
            return puzzles ? withPuzzleMeetings(p, config.party, ctx) : p;
          }),
        );
        const seen = yield* unseenMove(lens, store, r);
        const { knew } = yield* beliefsBefore(store, lens, r.seq);
        const shown = yield* seenFiredIn(store, lens, r.seq);
        return {
          command: r.plan.command,
          revision: r.seq,
          data:
            seen ??
            withTicks(
              {
                ...moveView(
                  { ...r.plan.output, fired: shown(r.plan.output.fired) },
                  lens,
                  knew,
                ),
                ...(yield* puzzlesMetIn(store, config.party, r.seq, lens)),
                ...simShown(r.plan.output, lens),
              },
              yield* tickLinesIn(store, lens, r.seq),
            ),
          warnings: [...r.plan.warnings, ...warnings],
          text: (d) =>
            isUnseen(d)
              ? unseenText(d)
              : [
                  `${d.movers.map((m) => m.name).join(", ")} moved to ${d.to.name}${d.minutes ? ` (${d.minutes} min)` : ""}${d.forced ? ` [forced: ${d.reason}]` : ""}. It is now ${d.clock.text}.`,
                  ...firedLines(d),
                  ...(d.clockTicks ?? []),
                  ...endedLines(d),
                  ...puzzleLines(d),
                  ...digestLines(d),
                ].join("\n"),
        } satisfies Shown<
          Ticks<MoveView & PuzzlesMet & { whileAway?: SimView }> | UnseenReply
        >;
      }),
    ),
).pipe(
  Command.withDescription(
    "Move characters or NPCs along an exit to a place; the clock runs for the leg",
  ),
);

export const travel = Command.make(
  "travel",
  {
    ids: moversArg,
    to: toFlag,
    by: Flag.String("by").pipe(
      Flag.withDescription(
        'A travel mode from bardo.json ("travel": {"modes": {"horse": 0.5}}) that multiplies the minutes',
      ),
      Flag.optional,
    ),
    gmReply: clockGmReplyFlag,
  },
  (input) =>
    guarded(input.gmReply, (view) =>
      Effect.gen(function* () {
        const { store, lens } = yield* view;
        yield* waitsForSetup(store, "travel");
        const config = yield* store.config;
        const { map } = yield* store.entities;
        const { calendar, warnings } = yield* calendarOf(store);
        const explore = yield* travelWorld(store);
        const checks = (yield* checksEncounters(store))
          ? yield* encounterWorld(store)
          : null;
        const sim = yield* simWorldOf(store);
        const r = yield* veiled(store, lens.kind === "gm", (unmet) =>
          store.commitWitnessed(({ ctx, session, knowledge }) => {
            const decided:
              | Plan<WithEncounters<WithSim<TravelOutput>>>
              | Refusal = veil(
              (entities) =>
                decideTravel(
                  {
                    ids: splitList(input.ids),
                    to: input.to,
                    by: opt(input.by),
                  },
                  {
                    config,
                    entities,
                    calendar,
                    knowledge,
                    session,
                    display: (id) => lens.display(id),
                    gmView: lens.kind === "gm",
                    ...explore,
                    sim,
                  },
                  ctx,
                ),
              map,
              unmet,
              [],
              MOVE_VEILED,
            );
            const p = isModuleOn(config, "puzzles")
              ? withPuzzleMeetings(decided, config.party, ctx)
              : decided;
            // one check at the end of each leg (module encounters)
            return checks
              ? withEncounters(
                  p,
                  (d) => legChecks(d.data, config.party),
                  checks,
                  ctx,
                  cryptoRng,
                )
              : p;
          }),
        );
        const seen = yield* unseenMove(lens, store, r);
        const { knew } = yield* beliefsBefore(store, lens, r.seq);
        const shown = yield* seenFiredIn(store, lens, r.seq);
        return {
          command: r.plan.command,
          revision: r.seq,
          data:
            seen ??
            withTicks(
              {
                ...travelView(
                  {
                    ...withoutEncounters(r.plan.output),
                    fired: shown(r.plan.output.fired),
                  },
                  lens,
                  knew,
                ),
                ...encountersShown(r.plan.output, lens, calendar),
                ...(yield* puzzlesMetIn(store, config.party, r.seq, lens)),
                ...simShown(r.plan.output, lens),
              },
              yield* tickLinesIn(store, lens, r.seq),
            ),
          warnings: [...r.plan.warnings, ...warnings],
          text: (d) => {
            if (isUnseen(d)) return unseenText(d);
            const legs = d.legs ?? [];
            return [
              `${d.movers.map((m) => m.name).join(", ")} travelled to ${d.to.name}${d.by ? ` by ${d.by}` : ""}: ${legs.length} leg(s), ${d.minutes} min. It is now ${d.clock.text}.`,
              ...legs.map(
                (l, n) =>
                  `  leg ${n + 1}: ${l.from.name} to ${l.to.name}, ${l.minutes} min${legWords(l)} (arrive ${l.arrive.text})`,
              ),
              ...(d.supplySpent
                ? [
                    `Supplies (${d.supplySpent.supplyStock.name}, ${d.supplySpent.supplyDays} day(s)): ${d.supplySpent.counters.map((c) => `${c.counter} ${c.before} to ${c.after}`).join(", ")}.`,
                  ]
                : []),
              ...firedLines(d),
              ...(d.clockTicks ?? []),
              ...endedLines(d),
              ...encounterLines(d),
              ...puzzleLines(d),
              ...digestLines(d),
            ].join("\n");
          },
        } satisfies Shown<
          | Ticks<
              TravelView & {
                encounters?: EncounterView;
                whileAway?: SimView;
              } & PuzzlesMet
            >
          | UnseenReply
        >;
      }),
    ),
).pipe(
  Command.withDescription(
    "Travel by the shortest route of exits; the clock runs for every leg",
  ),
);
