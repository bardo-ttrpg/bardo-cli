import { Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { bardoError } from "../errors.ts";
import { vetted } from "./narration.ts";
import { gmFlag, gmMark, run } from "./shared.ts";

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
        const checked = yield* vetted(input.text, "--text");
        return {
          command: "vet",
          revision: checked.revision,
          data: { view: "gm", clean: true, findings: [] },
          warnings: checked.warnings,
          text: gmMark(
            "gm",
            checked.warnings.length === 0
              ? "Clean: nothing the party may not hear."
              : "Nothing hidden from the party, but read the warning before you send it.",
          ),
        };
      }),
      { gm: true },
    ),
).pipe(
  Command.withDescription(
    "GM only: check a draft narration for hidden names, secrets and GM-only text before you send it (needs --gm)",
  ),
);
