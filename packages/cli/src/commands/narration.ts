import {
  isRefusal,
  lineWarnings,
  type VetFinding,
  validProse,
  vetNarration,
  type Warning,
} from "@bardo/core";
import { Effect } from "effect";
import { bardoError } from "../errors.ts";
import { viewLens } from "../lens.ts";
import { limitsRead } from "./safetyLines.ts";
import { open } from "./shared.ts";

export const MAX_DRAFT = 32_000;

/**
 * The check `bardo vet` runs: the draft against the party's lens, in the campaign as it is now.
 * `warnings`: the lines of the table it holds a word of, which never fails the draft.
 */
export const checkDraft = (text: string) =>
  Effect.gen(function* () {
    if (!validProse(text, MAX_DRAFT)) return { kind: "unreadable" } as const;
    const store = yield* open;
    const { lens } = yield* viewLens(store, { kind: "party" }, "fail-closed");
    const { map } = yield* store.entities;
    const findings = vetNarration(text, lens, map);
    const limits = yield* limitsRead(store);
    const warnings: readonly Warning[] = isRefusal(limits)
      ? [{ code: limits.code, message: limits.message }]
      : lineWarnings(limits.limits, [{ what: "The draft", text }]);
    return findings.length > 0
      ? ({ kind: "flagged", findings, warnings } as const)
      : ({
          kind: "clean",
          revision: (yield* store.state).revision,
          warnings,
        } as const);
  });

const line = (f: VetFinding) =>
  f.code === "HIDDEN_NAME"
    ? `${f.code} “${f.found}”: the party has not learned this name. Say “${f.use}” instead.`
    : f.code === "SECRET_VALUE"
      ? `${f.code} “${f.found}”: a secret value. Keep this unsaid.`
      : `${f.code} “${f.found}”: GM-only text. Keep this unsaid.`;

/** checkDraft, refusing a draft that cannot be read or says what the party may not hear. */
export const vetted = (text: string, flag: string) =>
  Effect.gen(function* () {
    const checked = yield* checkDraft(text);
    if (checked.kind === "unreadable")
      return yield* bardoError(
        "BAD_TEXT",
        `${flag} is the narration to check: up to ${MAX_DRAFT} characters, without control characters.`,
      );
    if (checked.kind === "flagged")
      return yield* bardoError(
        "NARRATION_LEAK",
        `The draft says what the party may not hear:\n${[...checked.findings.map(line), ...checked.warnings.map((w) => `${w.code} ${w.message}`)].join("\n")}`,
        "Rewrite those and run bardo vet --gm again before you narrate. This reply is for you alone, never the player.",
      );
    return checked;
  });
