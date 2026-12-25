import { decideRecord, recordView, veil } from "@bardo/core";
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { bardoError } from "../errors.ts";
import { viewLens } from "../lens.ts";
import { inFlag, tonguesFor } from "./langLines.ts";
import { vetted } from "./narration.ts";
import { veiled } from "./people.ts";
import {
  calendarOf,
  committed,
  gmMark,
  gmReplyFlag,
  many,
  namedIn,
  open,
  opt,
  partyReply,
  run,
  splitList,
  unseenText,
  waitsForSetup,
} from "./shared.ts";

export const record = Command.make(
  "record",
  {
    text: Argument.String("text").pipe(
      Argument.withDescription("What happened, in one sentence"),
    ),
    who: many(
      "who",
      "Exactly who witnessed it (comma-separated or repeated); overrides the place",
    ),
    gm: Flag.Boolean("gm").pipe(
      Flag.withDescription("GM-only: nobody witnesses it unless --who says so"),
      Flag.withDefault(false),
    ),
    at: Flag.String("at").pipe(
      Flag.withDescription("Where it happened (default: the party's place)"),
      Flag.optional,
    ),
    in: inFlag,
    narration: Flag.String("narration").pipe(
      Flag.withDescription(
        "Vet the narration you are about to send and record in one call (needs --gm-reply). Write it --narration=<text>",
      ),
      Flag.optional,
    ),
    gmReply: gmReplyFlag,
  },
  (input) =>
    run(
      Effect.gen(function* () {
        const store = yield* open;
        yield* waitsForSetup(store, "record");
        const narration = opt(input.narration);
        if (narration !== null && !input.gmReply)
          return yield* bardoError(
            "USAGE",
            "--narration names hidden names and secrets when it flags them: add --gm-reply, and never show the reply to the player.",
          );
        const draft =
          narration === null ? null : yield* vetted(narration, "--narration");
        const checked =
          draft === null
            ? []
            : draft.warnings.length === 0
              ? ["Narration is clean."]
              : ["Read the warning before you send the narration."];
        const language = opt(input.in);
        const tongues = yield* tonguesFor(store, language);
        const config = yield* store.config;
        const { map } = yield* store.entities;
        const who = input.who.length ? splitList(input.who) : null;
        const at = opt(input.at);
        const { calendar } = yield* calendarOf(store);
        const r = yield* veiled(store, input.gmReply, (unmet) =>
          store.commitWitnessed(({ ctx, session, knowledge }) =>
            veil(
              (entities) =>
                decideRecord(
                  { text: input.text, who, gm: input.gm, at, in: language },
                  {
                    config,
                    entities,
                    knowledge,
                    session,
                    calendar,
                    ...(tongues ? { tongues } : {}),
                  },
                  ctx,
                ),
              map,
              unmet,
            ),
          ),
        );
        const { lens } = yield* viewLens(
          store,
          input.gmReply ? { kind: "gm" } : { kind: "party" },
          "fail-closed",
        );
        // the reply is the party's sight of the record (docs/perception.md, "Replies"): one no
        // party member witnessed shows it nothing but the clock, and a witness the party did not
        // perceive is not named; a --gm record, which nobody witnesses, replies as the GM's, and
        // --gm-reply replies in full
        const o = r.plan.output;
        const seen = o.gm
          ? null
          : yield* partyReply(store, lens, r.seq, "record");
        if (seen?.unseen)
          return {
            ...committed(r, unseenText(seen.unseen)),
            data: seen.unseen,
            warnings: [],
          };
        const data = recordView(
          { ...o, witnesses: namedIn(o.witnesses, seen?.names ?? null) },
          lens,
        );
        return {
          ...committed(
            r,
            gmMark(
              input.gmReply ? "gm" : "party",
              [
                `Recorded ${data.event}${data.gm ? " (GM only)" : ""}${data.place ? ` at ${data.place.name}` : ""}. Witnesses: ${data.witnesses.map((w) => w.name).join(", ") || "none"}.`,
                ...checked,
              ].join(" "),
            ),
          ),
          data,
          ...(draft === null
            ? {}
            : { warnings: [...r.plan.warnings, ...draft.warnings] }),
        };
      }),
      // a flagged draft's words are the GM's to read, as vet --gm shows them
      { gm: input.gmReply && opt(input.narration) !== null },
    ),
).pipe(
  Command.withDescription("Record what happened; everyone present learns it"),
);
