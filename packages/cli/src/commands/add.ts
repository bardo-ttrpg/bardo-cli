import { decideAdd, ENTITY_KINDS, isRefusal, veil } from "@bardo/core";
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { bardoError } from "../errors.ts";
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
    like: Flag.String("like").pipe(
      Flag.withDescription(
        "An NPC only: copy this NPC's facts, counters, secrets, profile, text and shown-as",
      ),
      Flag.optional,
    ),
    count: Flag.Int("count").pipe(
      Flag.withDescription(
        'Make this many (1 to 20), named "<name> 1", "<name> 2" and so on, each its own event',
      ),
      Flag.withDefault(1),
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
        if (input.count < 1 || input.count > 20)
          return yield* bardoError("USAGE", "--count is between 1 and 20.");
        const one = (n: number | null) =>
          Effect.gen(function* () {
            // each copy its own commit, on a store that has read the one before
            const store = yield* open;
            const config = yield* store.config;
            const id = opt(input.id);
            const { map, paths } = yield* store.entities;
            const draft = (m: number | null) => ({
              kind: input.kind,
              name: m === null ? input.name : `${input.name} ${m}`,
              id: (id !== null && m !== null ? `${id}-${m}` : id) ?? undefined,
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
              like: opt(input.like) ?? undefined,
            });
            const r = yield* veiled(store, false, (unmet) =>
              store.commit((ctx) =>
                veil(
                  (entities) => {
                    const world = { config, entities, paths };
                    // every later copy is tried before the first is written; a thing's with the
                    // whole batch's quantity, which is what a container must hold
                    for (let m = 2; n === 1 && m <= input.count; m++) {
                      const later = draft(m);
                      const tried = decideAdd(
                        input.kind === "thing"
                          ? {
                              ...later,
                              quantity: (later.quantity ?? 1) * input.count,
                            }
                          : later,
                        world,
                        ctx,
                      );
                      if (isRefusal(tried)) return tried;
                    }
                    return decideAdd(draft(n), world, ctx);
                  },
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
            return {
              r,
              text: `Added ${o.kind} ${o.id} (${o.path})${o.at ? ` at ${o.at}` : ""}${o.shownAs ? `, shown as “${o.shownAs}”` : ""}.${o.neutralId ? ` The id is neutral because the ${o.kind} is secret; give --id to choose one.` : ""}${kept.length ? ` Stored ${kept.join(" and ")} for the GM.` : ""}${unseated.map((l) => `\n${l}`).join("")}`,
            };
          });
        if (input.count === 1) {
          const { r, text } = yield* one(null);
          return committed(r, text);
        }
        const first = yield* one(1);
        const made = [first];
        for (let n = 2; n <= input.count; n++) made.push(yield* one(n));
        const last = made.at(-1) ?? first;
        const done = committed(
          last.r,
          made.map((m) => m.text).join("\n"),
          made.slice(0, -1).flatMap((m) => m.r.plan.warnings),
        );
        return {
          ...done,
          data: {
            ...last.r.plan.output,
            ids: made.map((m) => m.r.plan.output.id),
          },
        };
      }),
    ),
).pipe(
  Command.withDescription(
    "Add a character, NPC, place, thing or faction (--gm: a faction the party has not heard of)",
  ),
);
