import {
  isRefusal,
  lineWarnings,
  validProse,
  vetNarration,
  type Warning,
} from "@bardo/core";
import { Effect } from "effect";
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
