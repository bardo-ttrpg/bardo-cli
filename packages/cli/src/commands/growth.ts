import {
  type AdvancementRule,
  type CreationRule,
  combatSettings,
  decideAdvance,
  decideCreate,
  decidePlace,
  decideXp,
  factHistory,
  isModuleOn,
  type Lens,
  type MadeStat,
  Namer,
  NO_CREATION_RULE_HINT,
  PARTY_VIEWER,
  parseAdvancement,
  parseCreation,
  seenBondReply,
  storedSight,
  veil,
} from "@bardo/core";
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { bardoError } from "../errors.ts";
import type { Store } from "../store.ts";
import { draftRefusal, draftRules, growthRules } from "./growthLines.ts";
import { veiled } from "./people.ts";
import { counterReply, unchangedForParty } from "./replies.ts";
import { unseatedLines } from "./sessionLines.ts";
import {
  anyShown,
  calendarOf,
  clockNow,
  committed,
  cryptoRng,
  gmNames,
  gmReplyFlag,
  guarded,
  many,
  open,
  opt,
  run,
  type Shown,
  type UnseenReply,
  unseenText,
} from "./shared.ts";

/** The campaign's one advancement rule; null when it has none. A broken one is BAD_FILE. */
const advancementRule = (store: Store) =>
  Effect.gen(function* () {
    const all = yield* growthRules<AdvancementRule>(
      store,
      "advancement",
      parseAdvancement,
    );
    const first = all[0];
    if (first === undefined) {
      const [draft] = yield* draftRules(store, "advancement", parseAdvancement);
      if (draft === undefined) return null;
      return yield* draftRefusal("NO_ADVANCEMENT_RULE", "advancement", draft);
    }
    if (all.length > 1)
      return yield* bardoError(
        "BAD_FILE",
        `The campaign has ${all.length} advancement rules (${all.map((r) => r.id).join(", ")}): it keeps one.`,
        "Merge them into one, or remove one, then run bardo check --accept.",
      );
    if (first.rule === null)
      return yield* bardoError(
        "BAD_FILE",
        `rules/${first.id}.md does not read [${first.issue}].`,
        "bardo check names the problem. Fix it by hand, then run bardo check --accept.",
      );
    return first.rule;
  });

/** A creation rule by id, or the campaign's only one; null when there is none. */
const creationRule = (store: Store, id: string | null) =>
  Effect.gen(function* () {
    const all = yield* growthRules<CreationRule>(
      store,
      "creation",
      parseCreation,
    );
    const found =
      id === null
        ? all.length === 1
          ? all[0]
          : undefined
        : all.find((r) => r.id === id);
    if (found === undefined) {
      const drafts = yield* draftRules(store, "creation", parseCreation);
      const draft = id === null ? drafts[0] : drafts.find((d) => d.id === id);
      if (draft !== undefined && (id !== null || all.length === 0))
        return yield* draftRefusal("NO_CREATION_RULE", "creation", draft);
      if (id === null && all.length > 1)
        return yield* bardoError(
          "USAGE",
          `The campaign has ${all.length} creation rules: name one with --by-rule (${all.map((r) => r.id).join(", ")}).`,
        );
      return null;
    }
    if (found.rule === null)
      return yield* bardoError(
        "BAD_FILE",
        `rules/${found.id}.md does not read [${found.issue}].`,
        "bardo check names the problem. Fix it by hand, then run bardo check --accept.",
      );
    return found.rule;
  });

const who = Argument.String("character").pipe(
  Argument.withDescription("The character or NPC"),
);
const reasonFlag = Flag.String("reason").pipe(
  Flag.withDescription("Why (the deed, the session's end)"),
  Flag.optional,
);

export const xp = Command.make(
  "xp",
  {
    id: who,
    amount: Argument.String("n").pipe(
      Argument.withDescription("How much experience: a whole number"),
    ),
    reason: reasonFlag,
    gmReply: gmReplyFlag,
  },
  (input) =>
    guarded(input.gmReply, (view) =>
      Effect.gen(function* () {
        const { store, lens } = yield* view;
        const rule = yield* advancementRule(store);
        const config = yield* store.config;
        const { map } = yield* store.entities;
        const { calendar } = yield* calendarOf(store);
        const r = yield* veiled(
          store,
          lens.kind === "gm",
          (unmet) =>
            store.commit((ctx) =>
              veil(
                (entities) =>
                  decideXp(
                    {
                      id: input.id,
                      amount: input.amount,
                      reason: opt(input.reason),
                    },
                    {
                      rule,
                      entity: entities.get(input.id) ?? null,
                      defeat: isModuleOn(config, "combat")
                        ? combatSettings(config).defeat
                        : null,
                      party: config.party,
                      entities,
                      calendar,
                    },
                    ctx,
                  ),
                map,
                unmet,
                ["USAGE"],
              ),
            ),
          ["USAGE"],
        );
        return yield* counterReply(store, lens, r);
      }),
    ),
).pipe(
  Command.withDescription(
    "Add experience by the campaign's advancement rule (a counter change)",
  ),
);

/**
 * An event's reply: the party's stored sight of it, as every player view reads it (the GM's whole
 * line with --gm-reply); null when no party member perceived it.
 */
const sightLine = (
  store: Store,
  lens: Lens,
  seq: number,
  command: string,
  gmLine?: string,
) =>
  Effect.gen(function* () {
    const config = yield* store.config;
    const { events } = yield* store.logs;
    const e = events.lines.find((x) => x.seq === seq);
    if (lens.kind === "gm") return gmLine ?? e?.summary ?? null;
    return seenBondReply(
      e === undefined
        ? null
        : (storedSight(e, PARTY_VIEWER, config.party) ?? null),
      Namer.of(lens),
      command,
    );
  });

const unseenShown = (store: Store, command: string, seq: number, gm?: string) =>
  Effect.gen(function* () {
    return anyShown({
      command,
      revision: seq,
      data: { seen: false, line: null, clock: yield* clockNow(store) },
      warnings: [],
      text: (d) => unseenText(d, gm),
    } satisfies Shown<UnseenReply>);
  });

export const advance = Command.make(
  "advance",
  { id: who, reason: reasonFlag, gmReply: gmReplyFlag },
  (input) =>
    guarded(input.gmReply, (view) =>
      Effect.gen(function* () {
        const { store, lens } = yield* view;
        const rule = yield* advancementRule(store);
        const config = yield* store.config;
        const { map } = yield* store.entities;
        const { calendar } = yield* calendarOf(store);
        const also = ["USAGE", "TOP_LEVEL", "NOT_ENOUGH_XP"] as const;
        const r = yield* veiled(
          store,
          lens.kind === "gm",
          (unmet) =>
            store.commitWitnessed(
              ({ ctx, knowledge, events }) =>
                veil(
                  (entities) =>
                    decideAdvance(
                      {
                        id: input.id,
                        reason: opt(input.reason),
                        gm: lens.kind === "gm",
                      },
                      {
                        entity: entities.get(input.id) ?? null,
                        rule,
                        party: config.party,
                        entities,
                        calendar,
                        beliefs: {
                          facts: factHistory(events),
                          claims: config.party.flatMap(
                            (p) => knowledge(p).claims,
                          ),
                        },
                        ...gmNames(lens),
                      },
                      ctx,
                    ),
                  map,
                  unmet,
                  also,
                ),
              { events: true },
            ),
          also,
        );
        const line = yield* sightLine(
          store,
          lens,
          r.seq,
          "advance",
          r.plan.gmSummary,
        );
        if (line === null) return yield* unseenShown(store, "advance", r.seq);
        const o = r.plan.output;
        return anyShown({
          command: "advance",
          revision: r.seq,
          data:
            lens.kind === "gm"
              ? { advanceLine: line, ...o }
              : { advanceLine: line },
          warnings: [],
          text: (d) => `${d.advanceLine}.`,
        } satisfies Shown<{ advanceLine: string }>);
      }),
    ),
).pipe(
  Command.withDescription(
    "Apply the next level of the advancement rule, once its threshold is met",
  ),
);

const statLine = (m: MadeStat) =>
  m.expr !== undefined
    ? `${m.name} ${m.expr} = ${m.value}`
    : `${m.name} ${m.value} (bought for ${m.cost ?? 0})`;

export const create = Command.make(
  "create",
  {
    id: Argument.String("id").pipe(
      Argument.withDescription("The new character's id"),
    ),
    name: Argument.String("name").pipe(
      Argument.withDescription(
        "Their name, in quotes (leave it out to place rolled values on a character already made)",
      ),
      Argument.optional,
    ),
    byRule: Flag.String("by-rule").pipe(
      Flag.withDescription(
        "The creation rule (default: the campaign's only one)",
      ),
      Flag.optional,
    ),
    assign: many(
      "assign",
      "stat=value: a bought stat's value, or where a rolled value goes (repeatable)",
    ),
    at: Flag.String("at").pipe(
      Flag.withDescription("Where they start (a place id)"),
      Flag.optional,
    ),
    text: Flag.String("text").pipe(
      Flag.withDescription("A description the players may see"),
      Flag.optional,
    ),
  },
  (input) =>
    Option.isNone(input.name)
      ? guarded(false, (view) =>
          Effect.gen(function* () {
            const given: (readonly [string, Option.Option<string>])[] = [
              ["--at", input.at],
              ["--text", input.text],
              ["--by-rule", input.byRule],
            ];
            const ignored = given.filter(([, v]) => Option.isSome(v));
            if (ignored.length > 0)
              return yield* bardoError(
                "USAGE",
                `--assign places values on an existing character and takes no ${ignored.map(([f]) => f).join(", ")}.`,
              );
            const { store, lens } = yield* view;
            const config = yield* store.config;
            const { map } = yield* store.entities;
            const r = yield* veiled(store, lens.kind === "gm", (unmet) =>
              store.commitWitnessed(
                ({ ctx, knowledge, events }) =>
                  veil(
                    (entities) =>
                      decidePlace(
                        { id: input.id, assign: input.assign },
                        {
                          entities,
                          events,
                          party: config.party,
                          beliefs: {
                            facts: factHistory(events),
                            claims: config.party.flatMap(
                              (p) => knowledge(p).claims,
                            ),
                          },
                        },
                        ctx,
                      ),
                    map,
                    unmet,
                    ["USAGE"],
                  ),
                { events: true },
              ),
            );
            // the party's sight of the placing, as advance's: the summary is the GM's
            const line = yield* sightLine(store, lens, r.seq, "create");
            // the party there saw no change (a --gm set had moved the truth): reply as set does
            const there = r.plan.data.witnesses;
            if (
              line === null &&
              Array.isArray(there) &&
              there.some((w) => config.party.includes(String(w)))
            )
              return anyShown({
                command: "create",
                revision: r.seq,
                data: { placeLine: null },
                warnings: r.plan.warnings,
                text: () => unchangedForParty(lens.display(input.id).name),
              } satisfies Shown<{ placeLine: null }>);
            if (line === null)
              return yield* unseenShown(
                store,
                "create",
                r.seq,
                "bardo history --gm shows it",
              );
            return anyShown({
              command: "create",
              revision: r.seq,
              data: { placeLine: line },
              warnings: r.plan.warnings,
              text: (d) => `${d.placeLine}.`,
            } satisfies Shown<{ placeLine: string }>);
          }),
        )
      : run(
          Effect.gen(function* () {
            const store = yield* open;
            const config = yield* store.config;
            const { map, paths } = yield* store.entities;
            const name = Option.getOrElse(input.name, () => "");
            const rule = yield* creationRule(store, opt(input.byRule));
            if (rule === null)
              return yield* bardoError(
                "NO_CREATION_RULE",
                opt(input.byRule) === null
                  ? "This campaign has no creation rule to make a character by."
                  : `No creation rule has the id “${opt(input.byRule)}”.`,
                NO_CREATION_RULE_HINT,
              );
            const r = yield* veiled(store, false, (unmet) =>
              store.commit((ctx) =>
                veil(
                  (entities) =>
                    decideCreate(
                      {
                        id: input.id,
                        name,
                        at: opt(input.at) ?? undefined,
                        text: opt(input.text) ?? undefined,
                        assign: input.assign,
                      },
                      { config, entities, paths, rule },
                      ctx,
                      cryptoRng,
                    ),
                  map,
                  unmet,
                  ["USAGE"],
                ),
              ),
            );
            const o = r.plan.output;
            const unseated = yield* unseatedLines(store, o.id);
            return committed(
              r,
              [
                `Made ${o.name} [${o.id}] by the rule ${o.rule}:`,
                ...o.madeStats.map((m) => `  ${statLine(m)}`),
                ...(o.pointsBudget === null
                  ? []
                  : [`Points: ${o.pointsSpent} of ${o.pointsBudget} spent.`]),
                "Show the player these rolls and values.",
                ...(o.placeable
                  ? [
                      `The rule lets the player place the rolled values: ask where each goes, then bardo create ${o.id} --assign <stat>=<value> ...`,
                    ]
                  : []),
                ...unseated,
              ].join("\n"),
            );
          }),
        ),
).pipe(
  Command.withDescription(
    "Make a party character by the campaign's creation rule: Bardo rolls or checks the point buy",
  ),
);
