import {
  clockValue,
  decideClockAdd,
  decideClockRemove,
  decideClockTick,
  factHistory,
  isModuleOn,
  Namer,
  PARTY_VIEWER,
  seenBondReply,
  storedSight,
} from "@bardo/core";
import { Effect, type Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { bardoError } from "../errors.ts";
import type { Success } from "../output.ts";
import type { Store } from "../store.ts";
import { clocksSeen, clockText } from "./clockLines.ts";
import {
  asFlag,
  calendarOf,
  committed,
  gmFlag,
  gmMark,
  gmReplyFlag,
  guarded,
  open,
  opt,
  run,
  type Shown,
  viewSpec,
} from "./shared.ts";
import { questsOf, threadsOf } from "./storyFiles.ts";
import { loadWorld } from "./worldLines.ts";

const list = (input: { as: Option.Option<string>; gm: boolean }) =>
  run(
    Effect.gen(function* () {
      const store = yield* open;
      const v = yield* clocksSeen(store, yield* viewSpec(input));
      // the clocks near full first
      const clocks = [...v.clocks].sort(
        (a, b) =>
          b.clockValue / b.clockSegments - a.clockValue / a.clockSegments ||
          (a.clockId < b.clockId ? -1 : 1),
      );
      return {
        command: "clock",
        revision: (yield* store.state).revision,
        data: { clockList: clocks },
        warnings: [],
        text: gmMark(
          v.lens.view,
          clocks.length
            ? clocks.map(clockText).join("\n")
            : "No progress clock the view knows of.",
        ),
      } satisfies Success;
    }),
    { gm: input.gm },
  );

const idArg = Argument.String("id").pipe(Argument.withDescription("The clock"));

const show = Command.make(
  "show",
  { id: idArg, as: asFlag, gm: gmFlag },
  (input) =>
    run(
      Effect.gen(function* () {
        const store = yield* open;
        const v = yield* clocksSeen(store, yield* viewSpec(input));
        const c = v.clocks.find((x) => x.clockId === input.id);
        if (c === undefined)
          return yield* bardoError(
            "UNKNOWN_CLOCK",
            `No clock the view knows of has the id “${input.id}”.`,
            "bardo clock lists them.",
          );
        return {
          command: "clock",
          revision: (yield* store.state).revision,
          data: c,
          warnings: [],
          text: gmMark(v.lens.view, clockText(c)),
        } satisfies Success;
      }),
      { gm: input.gm },
    ),
).pipe(Command.withDescription("One progress clock, as the view knows it"));

const clockWorld = (store: Store) =>
  Effect.gen(function* () {
    const config = yield* store.config;
    const { map } = yield* store.entities;
    const { calendar } = yield* calendarOf(store);
    // a deep world's polities may own goal clocks as factions do
    const w = isModuleOn(config, "world")
      ? yield* loadWorld(store, store.read, { history: false })
      : null;
    return {
      config,
      entities: map,
      calendar,
      quests: yield* questsOf(store),
      threads: yield* threadsOf(store),
      polities: w?.world.atlas?.polities.map((p) => p.id) ?? [],
    };
  });

const add = Command.make(
  "add",
  {
    name: Argument.String("name").pipe(
      Argument.withDescription("What it counts toward, in quotes"),
    ),
    segments: Argument.Int("segments").pipe(
      Argument.withDescription("How many segments: 2 to 12"),
    ),
    id: Flag.String("id").pipe(
      Flag.withDescription("Its id (default: made from the name)"),
      Flag.optional,
    ),
    quest: Flag.String("quest").pipe(
      Flag.withDescription("The quest it belongs to"),
      Flag.optional,
    ),
    faction: Flag.String("faction").pipe(
      Flag.withDescription("The faction working toward it"),
      Flag.optional,
    ),
    thread: Flag.String("thread").pipe(
      Flag.withDescription("The thread it belongs to"),
      Flag.optional,
    ),
    every: Flag.String("every").pipe(
      Flag.withDescription(
        "A deadline: one segment for each span of this that passes (1d, 6h)",
      ),
      Flag.optional,
    ),
    npc: Flag.String("npc").pipe(
      Flag.withDescription(
        "An NPC's personal clock toward their goal, which the world ticks (the simulation module; needs --gm)",
      ),
      Flag.optional,
    ),
    toward: Flag.String("toward").pipe(
      Flag.withDescription(
        "The place the goal is about: an NPC's (--npc) takes them there, a leg a day at most; news of a faction's (--faction) starts there when it fills (the simulation module)",
      ),
      Flag.optional,
    ),
    gm: Flag.Boolean("gm").pipe(
      Flag.withDescription(
        "A GM clock: no player view shows it, counts it or lets it change anything",
      ),
      Flag.withDefault(false),
    ),
  },
  (input) =>
    run(
      Effect.gen(function* () {
        const store = yield* open;
        const world = yield* clockWorld(store);
        const r = yield* store.commit((ctx) =>
          decideClockAdd(
            {
              name: input.name,
              segments: input.segments,
              id: opt(input.id),
              quest: opt(input.quest),
              faction: opt(input.faction),
              thread: opt(input.thread),
              every: opt(input.every),
              gm: input.gm,
              npc: opt(input.npc),
              toward: opt(input.toward),
            },
            world,
            ctx,
          ),
        );
        const c = r.plan.output;
        return committed(
          r,
          gmMark(
            input.gm ? "gm" : "party",
            `${input.gm ? "GM-only clock" : "Clock"} ${c.id}: ${c.name} ${clockValue(0, c.segments)}.${input.gm ? " No player view shows it; bardo clock --gm does (never show it to the player)." : ""}`,
          ),
        );
      }),
      { gm: input.gm },
    ),
).pipe(
  Command.withDescription(
    "A progress clock of 2 to 12 segments; --every makes it a deadline; --gm makes it the GM's",
  ),
);

const tick = Command.make(
  "tick",
  {
    id: idArg,
    n: Argument.String("n").pipe(
      Argument.withDescription(
        "How many segments (default 1; -1 takes one back)",
      ),
      Argument.optional,
    ),
    reason: Flag.String("reason").pipe(
      Flag.withDescription("Why it moves"),
      Flag.optional,
    ),
    gm: Flag.Boolean("gm").pipe(
      Flag.withDescription(
        "Nobody sees the tick: every view keeps the value it knew",
      ),
      Flag.withDefault(false),
    ),
    gmReply: gmReplyFlag,
  },
  (input) =>
    guarded(input.gmReply || input.gm, (view) =>
      Effect.gen(function* () {
        const { store, lens } = yield* view;
        const typed = opt(input.n) ?? "1";
        const n = /^[+-]?\d{1,2}$/.test(typed) ? Number(typed) : Number.NaN;
        const world = yield* clockWorld(store);
        const r = yield* store.commitWitnessed(
          ({ ctx, knowledge, events }) =>
            decideClockTick(
              {
                id: input.id,
                n,
                reason: opt(input.reason),
                gm: input.gm,
                party: lens.kind !== "gm",
              },
              { ...world, knowledge, facts: factHistory(events) },
              ctx,
            ),
          { events: true },
        );
        const noop = "noop" in r;
        const { events } = yield* store.logs;
        const e = noop ? undefined : events.lines.find((x) => x.seq === r.seq);
        const out = noop ? r.output : r.plan.output;
        // the party's sight of the tick: its line, or none (a GM clock is no player view's)
        const line =
          lens.kind === "gm"
            ? (e?.summary ?? null)
            : seenBondReply(
                e === undefined
                  ? null
                  : (storedSight(e, PARTY_VIEWER, world.config.party) ?? null),
                Namer.of(lens),
                "clock",
              );
        const data = { clockLine: line };
        return {
          command: "clock",
          revision: r.seq,
          data,
          warnings: noop ? r.warnings : r.plan.warnings,
          text: (d) =>
            d.clockLine === null
              ? noop && lens.kind === "gm"
                ? "Unchanged: the clock is at its end."
                : "Unchanged as far as the party knows. bardo history --gm shows the truth (never to the player)."
              : `${d.clockLine}${lens.kind === "gm" && out.filled ? "\nThe clock is full." : ""}${input.gm ? "\nNobody saw it (--gm): every view keeps the value it knew." : ""}`,
        } satisfies Shown<typeof data>;
      }),
    ),
).pipe(
  Command.withDescription(
    "Tick a progress clock (n may be negative); a full clock refuses; a GM clock needs --gm or --gm-reply",
  ),
);

const remove = Command.make(
  "remove",
  {
    id: idArg,
    gm: Flag.Boolean("gm").pipe(
      Flag.withDescription(
        "Remove a GM clock (a party reply refuses it as an id nothing has)",
      ),
      Flag.withDefault(false),
    ),
  },
  (input) =>
    run(
      Effect.gen(function* () {
        const store = yield* open;
        const world = yield* clockWorld(store);
        const r = yield* store.commit((ctx) =>
          decideClockRemove({ id: input.id, party: !input.gm }, world, ctx),
        );
        const c = r.plan.output;
        // a GM clock's name is the GM's: the reply echoes only the id typed
        return {
          ...committed(
            r,
            gmMark(
              input.gm ? "gm" : "party",
              c.gm ? `Removed clock ${c.id}.` : `Clock removed: ${c.name}.`,
            ),
          ),
          data: c.gm ? { clockId: c.id } : { clockId: c.id, clockName: c.name },
        };
      }),
      { gm: input.gm },
    ),
).pipe(Command.withDescription("Remove a progress clock"));

export const clock = Command.make(
  "clock",
  { as: asFlag, gm: gmFlag },
  list,
).pipe(
  Command.withDescription(
    "The progress clocks the view knows of, near full first; add, tick, show, remove",
  ),
  Command.withSubcommands([add, tick, show, remove]),
);
