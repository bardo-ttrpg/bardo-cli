import { decideAdd, ENTITY_KINDS, veil } from "@bardo/core";
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { veiled } from "./people.ts";
import { unseatedLines } from "./sessionLines.ts";
import { committed, many, open, opt, run } from "./shared.ts";

export const add = Command.make(
  "add",
  {
    kind: Argument.Literals("kind", ENTITY_KINDS).pipe(
      Argument.withDescription("character, npc, place, thing or faction"),
    ),
    name: Argument.String("name").pipe(
      Argument.withDescription("Its name, in quotes"),
    ),
    id: Flag.String("id").pipe(
      Flag.withDescription(
        "Its id (default: made from the name; a secret place or faction gets place-<n> or faction-<n>)",
      ),
      Flag.optional,
    ),
    at: Flag.String("at").pipe(
      Flag.withDescription(
        "Where it is: a place id, or for a thing who carries it",
      ),
      Flag.optional,
    ),
    shownAs: Flag.String("shown-as").pipe(
      Flag.withDescription("What characters see until they learn the name"),
      Flag.optional,
    ),
    exit: many(
      "exit",
      "A place's exit: place-id or place-id:minutes (repeatable)",
    ),
    fact: many("fact", "A fact: key=value (repeatable)"),
    counter: many("counter", "A counter: key=whole-number (repeatable)"),
    secret: many("secret", "A GM-only fact: key=value (repeatable)"),
    text: Flag.String("text").pipe(
      Flag.withDescription("Description players may see"),
      Flag.optional,
    ),
    gmText: Flag.String("gm-text").pipe(
      Flag.withDescription("Prose under ## GM only"),
      Flag.optional,
    ),
    gm: Flag.Boolean("gm").pipe(
      Flag.withDescription(
        "A faction only: one the party has not heard of (no player view shows it until they learn it)",
      ),
      Flag.withDefault(false),
    ),
    quantity: Flag.Int("quantity").pipe(
      Flag.withDescription(
        "A thing only: how many (a stack, such as 3 torches)",
      ),
      Flag.optional,
    ),
    capacity: Flag.Int("capacity").pipe(
      Flag.withDescription(
        "A thing only: it is a container that holds this many things (a stack counts by its count)",
      ),
      Flag.optional,
    ),
  },
  (input) =>
    run(
      Effect.gen(function* () {
        const store = yield* open;
        const config = yield* store.config;
        const { map, paths } = yield* store.entities;
        const r = yield* veiled(store, false, (unmet) =>
          store.commit((ctx) =>
            veil(
              (entities) =>
                decideAdd(
                  {
                    kind: input.kind,
                    name: input.name,
                    id: opt(input.id) ?? undefined,
                    at: opt(input.at) ?? undefined,
                    shownAs: opt(input.shownAs) ?? undefined,
                    exits: input.exit,
                    facts: input.fact,
                    counters: input.counter,
                    secrets: input.secret,
                    text: opt(input.text) ?? undefined,
                    gmText: opt(input.gmText) ?? undefined,
                    quantity: opt(input.quantity) ?? undefined,
                    capacity: opt(input.capacity) ?? undefined,
                    gm: input.gm,
                  },
                  { config, entities, paths },
                  ctx,
                ),
              map,
              unmet,
            ),
          ),
        );
        const o = r.plan.output;
        const kept = [
          ...(o.secrets ? [`${o.secrets} secret(s)`] : []),
          ...(o.gmText ? ["GM-only text"] : []),
        ];
        const unseated =
          o.kind === "character" ? yield* unseatedLines(store, o.id) : [];
        return committed(
          r,
          `Added ${o.kind} ${o.id} (${o.path})${o.at ? ` at ${o.at}` : ""}${o.shownAs ? `, shown as “${o.shownAs}”` : ""}.${o.neutralId ? ` The id is neutral because the ${o.kind} is secret; give --id to choose one.` : ""}${kept.length ? ` Stored ${kept.join(" and ")} for the GM.` : ""}${unseated.map((l) => `\n${l}`).join("")}`,
        );
      }),
    ),
).pipe(
  Command.withDescription(
    "Add a character, NPC, place, thing or faction (--gm: a faction the party has not heard of)",
  ),
);
