import { type FightLog, fightLog, viewCount } from "../fight/viewCount.ts";
import {
  type Beliefs,
  beliefsOf,
  believedBefore,
} from "../knowledge/beliefs.ts";
import type { Claim } from "../knowledge/knowledge.ts";
import type { EventLine, RollLine, ShownSides } from "../log/events.ts";
import { rollPerceives, SOMEONE } from "../log/perceived.ts";
import { eventSpecOf } from "../log/registry.ts";
import { clockLine, tickChange, tickedOf } from "../story/clocks.ts";
import { escapeRe } from "../text.ts";
import {
  believedCounter,
  type HeldHistory,
  heldHistory,
  knewBefore,
} from "../views/held.ts";
import type { Lens } from "../views/lens.ts";
import { namedIn } from "./named.ts";

/** The log a view reads one event against: every event by number, and the view's beliefs. */
export interface EventContext {
  readonly bySeq: ReadonlyMap<number, EventLine>;
  readonly beliefs: Beliefs;
  readonly held: HeldHistory;
  /** The log as a view's count of a fight reads it (fight/viewCount.ts). */
  readonly fights: FightLog;
  /** The entities as they are now: what a --gm line reads the real names from (gmLine). */
  readonly entities?: ReadonlyMap<
    string,
    { readonly header: { readonly name: string } }
  >;
}

/** The context of `events`, for a view whose viewers hold `claims`. */
export const eventContext = (
  events: readonly EventLine[],
  claims: readonly Claim[],
  entities?: EventContext["entities"],
): EventContext => ({
  ...(entities === undefined ? {} : { entities }),
  bySeq: new Map(events.map((e) => [e.seq, e])),
  beliefs: beliefsOf(events, claims),
  held: heldHistory(events),
  fights: fightLog(events),
});

/**
 * A roll's people as its line shows them to `lens`: who rolled and against whom (`someone` for
 * one none of its viewers perceived as it was made, null for the GM's own dice), and whom it is
 * about (null where it has none, or none of its viewers perceived them: rollPerceives), named as
 * the view knows them now. What the view knew before the roll or learns after it never changes
 * whom the line names.
 */
export function rollShows(lens: Lens, e: EventLine): ShownSides {
  const { who, vs, target, targetName } = e.data;
  // a table's roll is seen only where its roller is
  const side = (id: unknown) =>
    typeof id !== "string"
      ? null
      : e.command !== "roll"
        ? id
        : lens.kind === "gm" || rollPerceives(e.data, lens.viewers, id)
          ? lens.redact(id)
          : SOMEONE;
  const about =
    e.command === "roll" &&
    typeof target === "string" &&
    typeof targetName === "string" &&
    (lens.kind === "gm" || rollPerceives(e.data, lens.viewers, target))
      ? lens.redact(targetName)
      : null;
  return { who: side(who), vs: side(vs), target: about };
}

/**
 * An event as a view shows it: the command its line is labelled with and its summary. `standIn`:
 * the view perceives something of it but not its cause, so the line is built from what it
 * perceives alone (registry StandIn), and nothing else of the event (its command, data, ids or
 * rolls) may reach that view; `names` are what the line names.
 */
export interface ShownEvent {
  readonly command: string;
  readonly summary: string;
  readonly standIn: boolean;
  readonly names: readonly string[];
  /** What the event names that its line leaves out (EventSpec.unnamed): the view learns none of it. */
  readonly unnamed: readonly string[];
  /** What the line makes known, as its sight records it (named.ts lineNames reads it first). */
  readonly known?: readonly string[];
}

interface GmSwap {
  readonly re: RegExp;
  readonly to: ReadonlyMap<string, string>;
}
const swapCache = new WeakMap<
  Lens,
  WeakMap<object, Map<string, GmSwap | null>>
>();

/**
 * The names of a line's referenced entities, each to what a --gm view writes in its place: its
 * shown-as while unlearned, itself while its name shows. Two entities with one real name lean to
 * the shown-as. The names of other entities that hold a swapped name (a place "The Bell" holding
 * a hidden "Bell") are in the set too, written as they are, so a longer name always wins.
 */
const swapOf = (
  lens: Lens,
  ids: readonly string[],
  entities: NonNullable<EventContext["entities"]>,
): GmSwap | null => {
  const to = new Map<string, string>();
  for (const id of ids) {
    const real = entities.get(id)?.header.name;
    if (real === undefined || real === "") continue;
    const shown = lens.display(id).name;
    if (shown !== real) to.set(real, shown);
    else if (!to.has(real)) to.set(real, real);
  }
  const swapped = [...to].filter(([real, shown]) => real !== shown);
  if (swapped.length === 0) return null;
  for (const { header } of entities.values())
    if (
      !to.has(header.name) &&
      swapped.some(([real]) => header.name.includes(real))
    )
      to.set(header.name, header.name);
  const names = [...to.keys()].sort((a, b) => b.length - a.length);
  const edge = "[\\p{L}\\p{N}\\p{M}_]";
  const before = "[\\p{L}\\p{N}\\p{M}_'\u2019-]";
  return {
    re: new RegExp(
      `(?<!${before})(?:${names.map(escapeRe).join("|")})(?!${edge})`,
      "gu",
    ),
    to,
  };
};

/**
 * A stored line as a --gm view reads it: each entity the event names (namedIn) that the view
 * calls by another name than its real one (the shown-as of one the party has not learned,
 * Lens.display) is written by that name wherever the line holds its real name. Read time only:
 * the stored line keeps the real names. The match is whole-name and case-sensitive. A name the
 * line holds but the event does not reference (an event written before it stored the id), an
 * entity that is gone or renamed since, and a view without entities stay as written. Any other
 * view's line is returned as it is.
 */
export function gmLine(
  lens: Lens,
  e: EventLine,
  line: string,
  entities: EventContext["entities"],
): string {
  if (lens.view !== "gm" || entities === undefined) return line;
  const ids = [...new Set(namedIn(e))].sort();
  const perLens = swapCache.get(lens) ?? new WeakMap();
  swapCache.set(lens, perLens);
  const perEntities: Map<string, GmSwap | null> =
    perLens.get(entities) ?? new Map();
  perLens.set(entities, perEntities);
  const key = ids.join("\u0000");
  if (!perEntities.has(key)) perEntities.set(key, swapOf(lens, ids, entities));
  const swap = perEntities.get(key);
  return swap === null || swap === undefined
    ? line
    : line.replace(swap.re, (m) => swap.to.get(m) ?? m);
}

/** Whether `lens` may see event `e`, and the summary it sees. Null: hidden. */
export const eventFor = (
  lens: Lens,
  e: EventLine,
  context: EventContext,
  depth = 0,
): string | null => shownEvent(lens, e, context, depth)?.summary ?? null;

/** Whether `lens` may see event `e`, and how it shows it (ShownEvent). Null: hidden. */
export function shownEvent(
  lens: Lens,
  e: EventLine,
  context: EventContext,
  depth = 0,
): ShownEvent | null {
  const { bySeq } = context;
  const fired = firedOf(e);
  if (lens.kind === "gm")
    return {
      command: e.command,
      summary: [
        gmLine(lens, e, e.summary, context.entities),
        ...fired.map((f) => `${f.id}${f.gm ? " [GM]" : ""}: ${firedText(f)}`),
        ...tickedOf(e.data).map(
          (t) =>
            `${clockLine(t.name, t.before, t.after, t.segments) ?? t.name}${t.gm ? " [GM]" : ""}`,
        ),
      ].join(" | "),
      standIn: false,
      names: [],
      unnamed: [],
    };
  const seen = (id: unknown) =>
    typeof id === "string" && lens.viewers.includes(id);
  const witnessed = (w: unknown) => Array.isArray(w) && w.some(seen);
  const kind = eventSpecOf(e);
  const data = kind?.parse(e.data) ?? null;
  const s =
    kind === null || data === null
      ? null
      : {
          e,
          data,
          lens,
          seen,
          witnessed,
          shown: (seq: number | null) => {
            const target = seq === null ? undefined : bySeq.get(seq);
            return target && depth < 8
              ? eventFor(lens, target, context, depth + 1)
              : null;
          },
          before: (id: string, c: Parameters<typeof believedBefore>[3]) =>
            believedBefore(context.beliefs, lens.viewers, id, c, e.seq),
          knew: knewBefore(context.held, lens.viewers, e.seq),
          counterBefore: (
            holder: string,
            counter: string,
            truth: number | null,
          ) => believedCounter(context.held, holder, counter, truth, e.seq),
          fightCount: () => viewCount(context.fights, lens.viewers, e.seq),
        };
  const summary = kind === null || s === null ? null : kind.player(s);
  const shownFired = fired
    .filter((f) => !f.gm && witnessed(f.witnesses))
    .map((f) => `${f.id}: ${firedText(f)}`);
  // the progress clocks the clock passing ticked, as the view believed them before (a public
  // clock's; a GM clock's is no player view's)
  const shownTicks = tickedOf(e.data)
    .filter((t) => !t.gm && witnessed(t.witnesses))
    .flatMap(
      (t) =>
        clockLine(
          t.name,
          believedBefore(
            context.beliefs,
            lens.viewers,
            t.id,
            tickChange(t),
            e.seq,
          ) as number | null,
          t.after,
          t.segments,
        ) ?? [],
    );
  const line =
    typeof summary === "string" ? summary : (summary?.summary ?? null);
  const parts = [
    ...(line === null ? [] : [line]),
    ...shownFired,
    ...shownTicks,
  ];
  if (parts.length === 0) return null;
  // what fired alone, of an event the view saw nothing else of, is time passing to it
  const standIn =
    summary !== null && typeof summary !== "string"
      ? summary
      : line === null
        ? { command: "time", names: [] }
        : null;
  return {
    command: standIn?.command ?? e.command,
    summary: lens.redact(parts.join(" | ")),
    standIn: standIn !== null,
    names: standIn?.names ?? [],
    unnamed:
      line !== null && kind !== null && s !== null
        ? (kind.unnamed?.(s) ?? [])
        : [],
  };
}

/** Whom a roll is about, as its event's line names them to `lens` (rollShows): on the event's own roll. */
export const aboutOf = (
  lens: Lens,
  r: Pick<RollLine, "id" | "seq">,
  context: EventContext,
): { readonly target?: string } => {
  const e = context.bySeq.get(r.seq);
  const target =
    e === undefined || e.data.roll !== r.id ? null : rollShows(lens, e).target;
  return target === null ? {} : { target };
};

/** What fired, as a line says it: a sum of a recurring one's times says how many. */
const firedText = (f: {
  readonly text: string;
  readonly summedtimes?: unknown;
}) =>
  typeof f.summedtimes === "number"
    ? `${f.text} (${f.summedtimes} times)`
    : f.text;

export function firedOf(e: EventLine) {
  const f = e.data.fired;
  if (!Array.isArray(f)) return [];
  return f.filter(
    (
      x,
    ): x is {
      id: string;
      text: string;
      gm: boolean;
      witnesses: unknown;
      place?: unknown;
    } =>
      typeof x === "object" &&
      x !== null &&
      typeof x.id === "string" &&
      typeof x.text === "string" &&
      typeof x.gm === "boolean",
  );
}
