import {
  type CreationRule,
  isDraftRule,
  parseCreation,
  ruleKindOf,
} from "@bardo/core";
import { Effect } from "effect";
import type { Store } from "../store.ts";
/** The ids of the campaign's creation rules, for session zero's characters question. */
export const creationRuleIds = (store: Store) =>
  growthRules<CreationRule>(store, "creation", parseCreation).pipe(
    Effect.map((all) => all.map((r) => r.id)),
  );

/** What session zero's characters question adds when the campaign has a creation rule. */
export const creationHintOf = (ids: readonly string[]) =>
  ids.length === 0
    ? null
    : `This campaign has a creation rule (${ids.join(", ")}): make each character by it with bardo create <id> "<name>"${ids.length > 1 ? " --by-rule <rule>" : ""}, show the player the rolls, and let them place rolled values where the rule allows.`;

/** The ids of the campaign's drafts of one kind (`status: draft`): files that wait for the player's approval. */
export const draftRuleIds = (store: Store, kind: string) =>
  Effect.gen(function* () {
    const out: string[] = [];
    for (const name of yield* store.listMarkdown("rules")) {
      const text = yield* store.read(`rules/${name}`);
      if (text !== null && ruleKindOf(text) === kind && isDraftRule(text))
        out.push(name.slice(0, -".md".length));
    }
    return out;
  });

/** Why a rule that is only a draft is not used, for the refusal that would say there is none. */
export const waitingFor = (id: string) =>
  [
    `The rule ${id} waits for the player's approval, so Bardo does not use it yet.`,
    "Show the player the rule, then run bardo rules approve with its id (named above) after a yes.",
  ] as const;

/** The campaign's rules of one growth kind that read, by id: one still a draft (`rules put`) is not the campaign's yet. */
export const growthRules = <R>(
  store: Store,
  kind: "advancement" | "creation",
  parse: (text: string) => { ok: true; rule: R } | { ok: false; issue: string },
) =>
  Effect.gen(function* () {
    const out: { id: string; rule: R | null; issue: string | null }[] = [];
    for (const name of yield* store.listMarkdown("rules")) {
      const text = yield* store.read(`rules/${name}`);
      if (text === null || ruleKindOf(text) !== kind || isDraftRule(text))
        continue;
      const p = parse(text);
      out.push({
        id: name.slice(0, -".md".length),
        rule: p.ok ? p.rule : null,
        issue: p.ok ? null : p.issue,
      });
    }
    return out;
  });
