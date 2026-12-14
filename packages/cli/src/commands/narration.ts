import { type VetFinding, validProse, vetNarration } from "@bardo/core";
import { Effect } from "effect";
import { viewLens } from "../lens.ts";
import { open } from "./shared.ts";

export const MAX_DRAFT = 32_000;

/** What checking a draft narration against what the party knows found. */
type DraftCheck =
  | { readonly kind: "clean"; readonly revision: number }
  | { readonly kind: "unreadable" }
  | { readonly kind: "flagged"; readonly findings: readonly VetFinding[] };

/** The check `bardo vet` runs: the draft against the party's lens, in the campaign as it is now. */
export const checkDraft = (text: string) =>
  Effect.gen(function* () {
    if (!validProse(text, MAX_DRAFT)) return { kind: "unreadable" } as const;
    const store = yield* open;
    const { lens } = yield* viewLens(store, { kind: "party" }, "fail-closed");
    const { map } = yield* store.entities;
    const findings = vetNarration(text, lens, map);
    return findings.length > 0
      ? ({ kind: "flagged", findings } as const)
      : ({ kind: "clean", revision: (yield* store.state).revision } as const);
  });
