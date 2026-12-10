import { type EndedView, FIRED_SHOWN, type FiredView } from "@bardo/core";
import { Flag } from "effect/cli";
/**
 * One line per consequence that fired; past FIRED_SHOWN of them (a long jump), the first ones
 * and a count of the rest, which --json and bardo history list in full.
 */
export const firedLines = (f: FiredView) => {
  const lines = f.fired.map(
    (x) =>
      `Fired ${x.id}${"summedtimes" in x && typeof x.summedtimes === "number" ? ` ${x.summedtimes} more times, the last` : ""}${"gm" in x && x.gm ? " [GM only]" : ""}${x.place ? ` at ${x.place.name}` : ""}: ${x.text}${/[.!?…]["'”’)]?$/.test(x.text) ? "" : "."} Witnesses: ${x.witnesses.map((w) => w.name).join(", ") || "none"}.${"unwritten" in x && Array.isArray(x.unwritten) && x.unwritten.length ? ` Not learned (their knowledge file is full, bardo check --gm): ${x.unwritten.map((w: { name: string }) => w.name).join(", ")}.` : ""}`,
  );
  return lines.length > FIRED_SHOWN
    ? [
        ...lines.slice(0, FIRED_SHOWN),
        `...and ${lines.length - FIRED_SHOWN} more fired (${lines.length} in all): --json or bardo history lists every one.`,
      ]
    : lines;
};

/**
 * The --gm-reply flag of a command that moves the clock: its reply in the GM view, which also
 * lists the consequences that fired far off and the GM-only ones. The party's reply lists only
 * those its sight shows.
 */
export const clockGmReplyFlag = Flag.Boolean("gm-reply").pipe(
  Flag.withDescription(
    "GM view of the reply: it also lists the consequences that fired far off and the GM-only ones; it changes nothing anyone sees (never show it to the player)",
  ),
  Flag.withDefault(false),
);

/** Why a condition ended, as a reply says it: its time ran out, unless its cause says otherwise. */
export const endedWhy = (e: EndedView[number]) =>
  e.cause === "out"
    ? "out of the fight"
    : e.cause === "end"
      ? "the fight ended"
      : "its time ran out";

/** One line per condition that ended in the event, and why. */
export const endedLines = (d: { readonly ended?: EndedView }) =>
  (d.ended ?? []).map(
    (e) => `${e.who.name} is no longer ${e.condition} (${endedWhy(e)}).`,
  );
