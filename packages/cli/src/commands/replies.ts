import type { Lens } from "@bardo/core";
import {
  type CounterOutput,
  type CounterView,
  counterView,
  counterWarnings,
  gmLineOf,
  gmViewOf,
  PARTY_VIEWER,
  type Plan,
  seenBondReply,
  storedSight,
} from "@bardo/core";
import { Effect } from "effect";
import { viewLens } from "../lens.ts";
import type { Store } from "../store.ts";
import {
  anyShown,
  beliefsBefore,
  clockNow,
  partyReply,
  type Shown,
  type UnseenReply,
  unseenText,
} from "./shared.ts";
import { endedLines } from "./timeLines.ts";

/** A counter change's reply: the party's sight of it, or the GM's whole reply. */
export const counterReply = (
  store: Store,
  lens: Lens,
  r: { readonly plan: Plan<CounterOutput>; readonly seq: number },
) =>
  Effect.gen(function* () {
    const o = r.plan.output;
    const { counterBefore, knew } = yield* beliefsBefore(store, lens, r.seq);
    const shown = counterView(
      o,
      lens,
      counterBefore(o.id, o.counter, o.before),
      knew,
    );
    // one fixed pointer for the GM, whatever the change did: it tells the player nothing
    const gm = lens.kind !== "gm" && !o.party;
    const id = lens.display(o.id).id ?? "<id>";
    // the reply is the party's sight of the change (docs/perception.md, "Replies"): an NPC's
    // or a thing's counter shows it nothing (but a defeat it saw), only the fixed pointer
    const seen = yield* partyReply(store, lens, r.seq, "counter");
    if (seen.unseen) {
      const unseen = {
        ...seen.unseen,
        ...(gm ? { gmView: [gmViewOf(id)] } : {}),
      };
      return anyShown({
        command: r.plan.command,
        revision: r.seq,
        data: unseen,
        // a defeat the party saw in its fight: that fight's state is its to read
        warnings:
          unseen.line === null
            ? []
            : r.plan.warnings.filter((w) => w.code === "ONE_SIDE_LEFT"),
        text: (d) =>
          [
            d.line ??
              (gm
                ? `The party's view shows nothing of it. It is now ${d.clock.text}.`
                : unseenText(d)),
            ...(gm ? [gmLineOf(id)] : []),
          ].join("\n"),
      } satisfies Shown<UnseenReply & { gmView?: string[] }>);
    }
    // the same shape as a check's: a list, one for each side that is not the party's
    const data = gm ? { ...shown, gmView: [gmViewOf(id)] } : shown;
    return anyShown({
      command: r.plan.command,
      revision: r.seq,
      data,
      warnings: [...r.plan.warnings, ...counterWarnings(data)],
      text: (d) =>
        `${
          typeof d.after === "number"
            ? `${d.name}: ${d.counter} ${d.before ?? "unset"} -> ${d.after}${d.atOrBelowZero === true ? " (0 or below: apply what the rules say)" : ""}`
            : !gm
              ? `${d.name}: ${d.counter} ${d.before} -> ${d.after} (a secret counter: its value is not shown; bardo scene --gm --as ${id} shows it, never to the player)`
              : `${d.name}: ${d.counter} ${typeof d.delta === "number" ? `${d.delta >= 0 ? "+" : ""}${d.delta}` : d.setValue ? "set" : "changed"}`
        }.${d.defeated ? ` ${d.name} is defeated and out of the fight.` : ""}${d.broke ? ` ${d.name} is now broken.` : d.mended ? ` ${d.name} is no longer broken.` : ""}${endedLines(
          d,
        )
          .map((l) => `\n${l}`)
          .join("")}${gm ? `\n${gmLineOf(id)}` : ""}`,
    } satisfies Shown<CounterView & { gmView?: string[] }>);
  });

/**
 * The reply of event `seq`, made under `command`: the GM's view its whole summary and output; a
 * player view the line its party's stored sight read of it, or, when the party read no line of it,
 * the unseen reply (the clock alone).
 */
export const sightReply = <O>(
  store: Store,
  lens: Lens,
  r: { readonly seq: number; readonly plan: Plan<O> },
  command: string,
  key: string,
) =>
  Effect.gen(function* () {
    const { events } = yield* store.logs;
    const config = yield* store.config;
    const e = events.lines.find((x) => x.seq === r.seq);
    // the party's lens as the event left the campaign: a thing it made is known by its name
    const after =
      lens.kind === "gm"
        ? lens
        : (yield* viewLens(store, { kind: "party" }, "fail-closed")).lens;
    const line =
      lens.kind === "gm"
        ? (e?.summary ?? null)
        : seenBondReply(
            e === undefined
              ? null
              : (storedSight(e, PARTY_VIEWER, config.party) ?? null),
            after,
            command,
          );
    if (line === null)
      return anyShown({
        command,
        revision: r.seq,
        data: { seen: false, line: null, clock: yield* clockNow(store) },
        warnings: [],
        text: (d) => unseenText(d),
      } satisfies Shown<UnseenReply>);
    return anyShown({
      command,
      revision: r.seq,
      data:
        lens.kind === "gm"
          ? { [key]: line, ...(r.plan.output as object) }
          : { [key]: line },
      warnings: lens.kind === "gm" ? r.plan.warnings : [],
      text: (d: Record<string, unknown>) => `${String(d[key])}.`,
    });
  });

/**
 * A set the party was there for that shows them no change: one that changes nothing, a change
 * only the truth or a secret had, an unset of a fact none of them knows. All read alike, so the
 * reply never shows that the truth was otherwise (review m7-fixes P3-A, m7-fixes-2 P3-3); it
 * points the GM to where a change of the truth shows (review m7-fixes-2 P3-5).
 */
export const unchangedForParty = (name: string) =>
  `Unchanged as far as the party knows: nothing they see of ${name} changed. It may still have changed the truth: bardo history --gm shows it (never to the player).`;
