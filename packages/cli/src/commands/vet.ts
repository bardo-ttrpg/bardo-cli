import type { VetFinding } from "@bardo/core";
import { Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { bardoError } from "../errors.ts";
import { checkDraft, MAX_DRAFT } from "./narration.ts";
import { gmFlag, gmMark, run } from "./shared.ts";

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
        const checked = yield* checkDraft(input.text);
        if (checked.kind === "unreadable")
          return yield* bardoError(
            "BAD_TEXT",
            `--text is the narration to check: up to ${MAX_DRAFT} characters, without control characters.`,
          );
        if (checked.kind === "flagged")
          return yield* bardoError(
            "NARRATION_LEAK",
            `The draft says what the party may not hear:\n${[...checked.findings.map(line), ...checked.warnings.map((w) => `${w.code} ${w.message}`)].join("\n")}`,
            "Rewrite those and run bardo vet --gm again before you narrate. This reply is for you alone, never the player.",
          );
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
