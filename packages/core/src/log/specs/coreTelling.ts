import { learnEventChanges } from "../heldChanges.ts";
import { any, gmReasonOut, idList, kind, nameIn, str } from "./shared.ts";
import type { Data, PlayerSummary, StandIn } from "./types.ts";

interface RecordData {
  readonly text: string | null;
  readonly witnesses: unknown;
  readonly language: string | null;
  readonly languageName: string | null;
  readonly understood: unknown;
  readonly recognised: unknown;
}

/**
 * Speech in a language the view's characters do not speak (languages module): they perceive that
 * someone spoke, and in which tongue if they know of it, never a word of what was said. The line
 * is built from that alone, so twins whose speech differs only in its words read it alike.
 */
const speechLost = (
  s: PlayerSummary<unknown>,
  data: { readonly languageName?: unknown; readonly recognised?: unknown },
  who: string,
  names: readonly string[],
): StandIn => ({
  command: "speech",
  summary: `${who} in ${
    s.witnessed(data.recognised) && typeof data.languageName === "string"
      ? data.languageName
      : "a tongue they did not know"
  }, in words they could not follow.`,
  names,
});

export const recordSpec = kind<RecordData>({
  command: "record",
  action: "*",
  module: "core",
  gate: "play",
  writes: ["knowledge", "session-log"],
  parse: (d) => ({
    text: str(d.text),
    witnesses: d.witnesses,
    language: str(d.language),
    languageName: str(d.languageName),
    understood: d.understood,
    recognised: d.recognised,
  }),
  player: (s) =>
    !s.witnessed(s.data.witnesses)
      ? null
      : s.data.language === null
        ? s.data.text
        : s.witnessed(s.data.understood)
          ? `${s.data.text ?? ""} (in ${s.data.languageName ?? s.data.language})`
          : speechLost(s, s.data, "Someone spoke", []),
});

export const learnSpec = kind({
  command: "learn",
  action: "*",
  module: "core",
  gate: "play",
  writes: ["knowledge"],
  parse: any,
  // The learner's own view reads what they learned. A view of several characters that holds
  // the learner (the party's) sees only that they learned or forgot something: it is private
  // learning, and still something happening to the party (review m10-fixes-5 P2-1).
  player: (s) =>
    !s.seen(s.data.who)
      ? null
      : s.lens.kind === "character"
        ? s.e.summary
        : `${nameIn(s)(String(s.data.who))} ${typeof s.data.forget === "string" ? "forgot" : "learned"} something.`,
  // --condition: the learner is told whether its holder has it
  held: learnEventChanges,
});

// A teller passes on what they believe: the listener and everyone there who can hear learn it.
export const tellSpec = kind<Data>({
  command: "tell",
  action: "*",
  actors: (d) => idList(d.teller),
  module: "core",
  gate: "play",
  writes: ["knowledge"],
  parse: any,
  // the teller hears their own telling; in a language, only those who speak it follow it
  player: (s) =>
    !(s.seen(s.data.teller) || s.witnessed(s.data.witnesses))
      ? null
      : typeof s.data.language !== "string" ||
          s.seen(s.data.teller) ||
          s.witnessed(s.data.understood)
        ? gmReasonOut(s, s.e.summary, s.data.teller, s.data.listener)
        : speechLost(
            s,
            s.data,
            `${nameIn(s)(String(s.data.teller))} spoke to ${nameIn(s)(String(s.data.listener))}`,
            idList([s.data.teller, s.data.listener]),
          ),
});

// The holder doubts a claim, or all a teller told them: their own views show it.
export const distrustSpec = kind<Data>({
  command: "distrust",
  action: "*",
  module: "core",
  gate: "play",
  writes: ["knowledge"],
  parse: any,
  player: ({ e, data, seen }) => (seen(data.holder) ? e.summary : null),
});
