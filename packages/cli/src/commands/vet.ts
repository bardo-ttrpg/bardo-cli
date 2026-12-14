import { type VetFinding, validProse, vetNarration } from "@bardo/core";
import { Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { bardoError } from "../errors.ts";
import { viewLens } from "../lens.ts";
import { gmFlag, gmMark, open, run } from "./shared.ts";

const MAX_DRAFT = 32_000;

const line = (f: VetFinding) =>
  f.code === "HIDDEN_NAME"
    ? `${f.code} “${f.found}”: the party has not learned this name. Say “${f.use}” instead.`
    : f.code === "SECRET_VALUE"
      ? `${f.code} “${f.found}”: a secret value. Keep this unsaid.`
      : `${f.code} “${f.found}”: GM-only text. Keep this unsaid.`;

export const vet = Command.make(
  "vet",
  {
    gm: gmFlag,
    text: Flag.String("text").pipe(
      Flag.withDescription(
        "The narration you are about to send to the player. Write it --text=<the narration>, with the equals sign",
      ),
    ),
  },
  (input) =>
    run(
      Effect.gen(function* () {
        if (!input.gm)
          return yield* bardoError(
            "USAGE",
            "vet names hidden names and secrets in its reply: run it with --gm, and never show its output to the player.",
            "Run bardo vet --gm --text=<the narration>.",
          );
        if (!validProse(input.text, MAX_DRAFT))
          return yield* bardoError(
            "BAD_TEXT",
            `--text is the narration to check: up to ${MAX_DRAFT} characters, without control characters.`,
          );
        const store = yield* open;
        const { lens } = yield* viewLens(
          store,
          { kind: "party" },
          "fail-closed",
        );
        const { map } = yield* store.entities;
        const found = vetNarration(input.text, lens, map);
        if (found.length > 0)
          return yield* bardoError(
            "NARRATION_LEAK",
            `The draft says what the party may not hear:\n${found.map(line).join("\n")}`,
            "Rewrite those and run bardo vet --gm again before you narrate. This reply is for you alone, never the player.",
          );
        return {
          command: "vet",
          revision: (yield* store.state).revision,
          data: { view: "gm", clean: true, findings: [] },
          warnings: [],
          text: gmMark("gm", "Clean: nothing the party may not hear."),
        };
      }),
      { gm: true },
    ),
).pipe(
  Command.withDescription(
    "GM only: check a draft narration for hidden names, secrets and GM-only text before you send it (needs --gm)",
  ),
);
