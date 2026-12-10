import { endedWords } from "../heldText.ts";
import type { Data, EventSpec, PlayerSummary, StandIn } from "./types.ts";

export const str = (x: unknown) => (typeof x === "string" ? x : null);
export const any = (d: Data): Data => d;
/** Names as a sentence lists them: `Wren`, `Wren and Tamsin`, `Wren, Tamsin and Ide`. */
export const andNames = (xs: readonly string[]) =>
  xs.length <= 1
    ? (xs[0] ?? "")
    : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
/** The ids among `x`: one id, or a list of them. */
export const idList = (x: unknown): string[] =>
  (Array.isArray(x) ? x : [x]).filter(
    (v): v is string => typeof v === "string",
  );

export const ENTITIES = [
  "characters",
  "npcs",
  "places",
  "things",
  "factions",
] as const;
/**
 * What the clock passing writes: arrivals, witnesses' knowledge, the session log, a fired
 * deadline's quest, and the world's chronicle (its ticks, module simulation).
 */
export const PASSING = [
  ...ENTITIES,
  "knowledge",
  "session-log",
  "quests",
  "chronicle",
] as const;

export const kind = <D = Data>(k: EventSpec<D>): EventSpec =>
  k as unknown as EventSpec;

/** One kind per action, plus "*" for an action this version does not know, all alike. */
export const actions = <D = Data>(
  actionList: readonly string[],
  k: Omit<EventSpec<D>, "action">,
  per: Readonly<Record<string, Partial<EventSpec<D>>>> = {},
): EventSpec[] =>
  [...actionList, "*"].map((action) =>
    kind<D>({ ...k, action, ...(per[action] ?? {}) }),
  );

export const hidden = () => null;
export const notGm = ({ e, data }: PlayerSummary<Data>) =>
  data.gm === false ? e.summary : null;
export const summary = ({ e }: PlayerSummary<unknown>) => e.summary;
export const ifWitnessed = ({ e, data, witnessed }: PlayerSummary<Data>) =>
  witnessed(data.witnesses) ? e.summary : null;
export const nameIn = (s: PlayerSummary<unknown>) => (id: string) =>
  s.lens.display(id).name;

/**
 * The summary with only the conditions that ended where the view saw them end, of those it knew
 * of: the GM's summary names them all, and `data.shown` is it without them.
 */
export const withEnded = (s: PlayerSummary<Data>): string =>
  typeof s.data.shown === "string"
    ? `${s.data.shown}${endedWords(s.data.ended, (h, c, w, told) => s.knew(h, c, told) && s.witnessed(w), nameIn(s))}`
    : s.e.summary;

/** The conditions the view knew of and saw end in the event, as `; <holder> is no longer <c>`; "" for none. */
export const endedSeen = (s: PlayerSummary<Data>) =>
  endedWords(
    s.data.ended,
    (h, c, w, told) => s.knew(h, c, told) && s.witnessed(w),
    nameIn(s),
  );

/**
 * The clock an event the view saw nothing of ran on (an NPC's journey, a far fight's round): the
 * party lives through it as it lives through the GM passing time, so its views read it exactly
 * as `time advance` of the same span reads (`data.passed`, time.ts passedText): command `time`,
 * the span and the clock, what ended in front of them, and no reason (review m10-fixes-8 P1-1).
 * Null when it spent no time, and for an event written before Bardo recorded `passed`.
 */
export const timePassed = (s: PlayerSummary<Data>): StandIn | null =>
  typeof s.data.passed === "string"
    ? { command: "time", summary: `${s.data.passed}${endedSeen(s)}`, names: [] }
    : null;

/** Whether any of these people is one of the party's characters: an event about the party. */
export const aboutParty = (s: PlayerSummary<unknown>, ...ids: unknown[]) =>
  ids.some((id) => typeof id === "string" && s.lens.party.includes(id));

export const gmReasonOut = (
  s: PlayerSummary<unknown>,
  line: string,
  ...about: unknown[]
): string => {
  if (aboutParty(s, ...about)) return line;
  const { reason, mod, modReason } = s.e.data as Data;
  let out =
    typeof reason === "string" && reason !== ""
      ? line
          .split(`[forced: ${reason}]`)
          .join("[forced]")
          .split(` (${reason})`)
          .join("")
      : line;
  // a situational modifier keeps its amount, which the totals show, but not the GM's reason for it
  if (typeof mod === "number" && typeof modReason === "string") {
    const amount = `${mod >= 0 ? "+" : ""}${mod}`;
    out = out.split(` (${amount} ${modReason})`).join(` (${amount})`);
  }
  return out;
};

export const mine = (party: readonly string[]) => (id: unknown) =>
  typeof id === "string" && party.includes(id);

export const isIds = (x: unknown) =>
  Array.isArray(x) && x.every((v) => typeof v === "string");
