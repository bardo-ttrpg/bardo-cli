import {
  type CreationRule,
  isDraftRule,
  parseCreation,
  ruleKindOf,
} from "@bardo/core";
import { Effect } from "effect";
import { bardoError } from "../errors.ts";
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

/** The campaign's drafts of one kind (`status: draft`): files that wait for the player's approval, and why one does not read. */
export const draftRules = (
  store: Store,
  kind: string,
  parse: (text: string) => { ok: true } | { ok: false; issue: string },
) =>
  Effect.gen(function* () {
    const out: { id: string; issue: string | null }[] = [];
    for (const name of yield* store.listMarkdown("rules")) {
      const text = yield* store.read(`rules/${name}`);
      if (text === null || ruleKindOf(text) !== kind || !isDraftRule(text))
        continue;
      const p = parse(text);
      out.push({
        id: name.slice(0, -".md".length),
        issue: p.ok ? null : p.issue,
      });
    }
    return out;
  });

/** The refusal for a draft in place of a rule: it waits for the player when it reads, and is a file that does not read when it does not. */
export const draftRefusal = (
  code: "NO_ADVANCEMENT_RULE" | "NO_CREATION_RULE",
  kind: string,
  draft: { readonly id: string; readonly issue: string | null },
) =>
  draft.issue === null
    ? bardoError(
        code,
        `The ${kind} rule ${draft.id} waits for the player's approval, so Bardo does not use it yet.`,
        "Show the player the rule, then run bardo rules approve with its id (named above) after a yes.",
      )
    : bardoError(
        "BAD_FILE",
        `The ${kind} rule ${draft.id} (a draft) does not read [${draft.issue}].`,
        "bardo check names the problem. Put the rule again with bardo rules put (a draft is replaced), or fix the file by hand and run bardo check --accept.",
      );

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
