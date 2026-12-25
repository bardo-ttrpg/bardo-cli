import type { ModuleLine } from "@bardo/core";
import { Flag } from "effect/cli";
import type { Committed, Unchanged } from "../store.ts";
/** The line naming the starter tables a module switched on brought in; none when it brought none. */
export const tablesCopiedLine = (ids: readonly string[]) =>
  ids.length === 0
    ? []
    : [
        `Copied Bardo's starter ${ids.join(" and ")} into tables/ for the oracle's twist: edit ${ids.length > 1 ? "them" : "it"} to fit the setting, then run bardo check --accept.`,
      ];

/** With `how`: when to choose each and what it needs, where the GM is choosing. */
export const moduleLinesText = (lines: readonly ModuleLine[], how = false) =>
  lines.map(
    (m) =>
      `  [${m.isOn ? "on" : "off"}] ${m.moduleId} (${m.moduleName}): ${m.goodFor}${how ? `\n      Use when ${m.useWhen}. Needs: ${m.moduleNeeds}.` : ""}`,
  );

/** For a command that switches modules: write AGENTS.md again over hand edits, keeping a copy. */
export const guideForce = Flag.Boolean("force").pipe(
  Flag.withDescription(
    "Write AGENTS.md again even with hand edits outside ## Your notes (a copy of the old file is kept)",
  ),
  Flag.withDefault(false),
);

/** Where a forced switch kept the hand-edited AGENTS.md it replaced (Committed.guide); null when it replaced none. */
export const guideKeptBy = (r: Committed<unknown> | Unchanged<unknown>) =>
  "noop" in r ? null : (r.guide?.kept ?? null);

export const guideKeptLine = (kept: string | null) =>
  kept === null ? [] : [`The hand-edited AGENTS.md is kept in ${kept}.`];
