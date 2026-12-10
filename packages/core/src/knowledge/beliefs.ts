import type { Scalar } from "../entity/entityFile.ts";
import { type EventLine, undoneSeqs } from "../log/events.ts";
import type { Believed, FactChange } from "../log/factChanges.ts";
import { puzzlesMetOf } from "../log/puzzleMet.ts";
import { eventSpecOf } from "../log/registry.ts";
import { PROGRESS_KEY, tickChange, tickedOf } from "../story/clocks.ts";
import type { Entity } from "../world.ts";
import { type Claim, nameStamp, secretFact } from "./knowledge.ts";

/** One open value of a fact a set event wrote, and who saw it. */
export interface Seen {
  readonly seq: number;
  readonly before: Scalar | null;
  readonly after: Scalar | null;
  readonly witnesses: readonly string[];
}

/**
 * Every open fact an event changed (EventSpec.facts: `bardo set`), per entity and key, in the order of the log (undone
 * events left out): what each change wrote and who saw it. An entity made out of another
 * (EventSpec.derives: a part split off a stack) starts with its source's history.
 */
export function factHistory(
  events: readonly EventLine[],
): ReadonlyMap<string, readonly Seen[]> {
  const undone = undoneSeqs(events);
  const out = new Map<string, Seen[]>();
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    const spec = eventSpecOf(e);
    if (!spec || e.undoes !== null || undone.has(e.seq)) continue;
    // a part split off a stack starts with the stack's history alone: what anyone saw of it,
    // never what an earlier thing of the same id had (review m7-fixes-2 P3-6)
    const made = spec.derives?.(e.data) ?? null;
    if (made) {
      for (const k of [...out.keys()])
        if (k.startsWith(`${made.to}#`)) out.delete(k);
      for (const [k, list] of [...out])
        if (k.startsWith(`${made.from}#`))
          out.set(`${made.to}#${k.slice(made.from.length + 1)}`, [...list]);
    }
    const add = (id: string, c: FactChange, witnesses: readonly string[]) => {
      if (c.secret) return;
      const k = `${id}#${c.key}`;
      const list = out.get(k) ?? [];
      list.push({ seq: e.seq, before: c.before, after: c.after, witnesses });
      out.set(k, list);
    };
    // the progress clocks the clock passing ticked (commands/clock.ts): each a fact of its clock
    for (const t of tickedOf(e.data)) add(t.id, tickChange(t), t.witnesses);
    // the puzzles party characters came upon as they arrived (commands/puzzle.ts): facts of each
    for (const m of puzzlesMetOf(e.data))
      for (const c of m.changes) add(m.id, c, m.witnesses);
    const facts = spec.facts;
    if (!facts) continue;
    const id = e.data.id;
    if (typeof id !== "string") continue;
    const w = e.data.witnesses;
    const witnesses = Array.isArray(w)
      ? w.filter((x): x is string => typeof x === "string")
      : [];
    for (const c of facts(e.data)) add(id, c, witnesses);
  }
  return out;
}

/** What a player view's beliefs are decided from: the facts `bardo set` changed and the viewers' claims. */
export interface Beliefs {
  readonly facts: ReadonlyMap<string, readonly Seen[]>;
  readonly claims: readonly Claim[];
}

/** What some viewers believe of one fact: its value, and the event they know it from (-1: none). */
export interface Belief {
  readonly value: Scalar | null;
  readonly at: number;
}

/**
 * The value of one fact as `viewers` believed it just before event `upTo`: the value of the
 * latest earlier change any viewer saw, or was told of with `learn --secret <id>:<key>` (a claim
 * stamped with the value it learned); when none of them knows of a change, the value from before
 * the first change, else `fallback` (the value when no earlier change is in the log). The
 * viewers together believe what the one of them who knows of the latest change believes.
 */
export function beliefOf(
  entityId: string,
  key: string,
  viewers: readonly string[],
  beliefs: Beliefs,
  upTo: number,
  fallback: Scalar | null,
): Belief {
  const prior = (beliefs.facts.get(`${entityId}#${key}`) ?? []).filter(
    (s) => s.seq < upTo,
  );
  const first = prior[0]?.before ?? (prior.length ? null : fallback);
  const valueAt = (seq: number): Scalar | null => {
    const last = prior.filter((s) => s.seq <= seq).at(-1);
    return last ? last.after : first;
  };
  let best = -1;
  let value = first;
  for (const s of prior)
    if (s.seq > best && s.witnesses.some((w) => viewers.includes(w))) {
      best = s.seq;
      value = s.after;
    }
  const id = secretFact(entityId, key);
  for (const c of beliefs.claims)
    if (
      viewers.includes(c.holder) &&
      c.about.kind === "fact" &&
      c.about.id === id &&
      c.state !== "forgotten" &&
      !c.gmOnly &&
      c.valued !== undefined &&
      c.at > best &&
      c.at < upTo
    ) {
      const v = valueAt(c.at);
      if (v !== null && nameStamp(String(v)) === c.valued) {
        best = c.at;
        value = v;
      }
    }
  return { value, at: best };
}

const believedValue = (
  entityId: string,
  key: string,
  viewers: readonly string[],
  beliefs: Beliefs,
  upTo: number,
  fallback: Scalar | null,
): Scalar | null =>
  beliefOf(entityId, key, viewers, beliefs, upTo, fallback).value;

/**
 * What each holder believed of a fact just before a set changed it, kept in the set's event so
 * that a player view shows the change as its viewers saw it then, whatever is undone or learned
 * later (review m7-fixes P3-D): `first` for a viewer who knew of no change, else theirs.
 */
export function believedAt(
  entityId: string,
  key: string,
  holders: readonly string[],
  beliefs: Beliefs,
  seq: number,
  fallback: Scalar | null,
): Believed {
  const by: Record<string, Belief> = {};
  for (const h of [...new Set(holders)].sort()) {
    const b = beliefOf(entityId, key, [h], beliefs, seq, fallback);
    if (b.at >= 0) by[h] = b;
  }
  return {
    first: beliefOf(entityId, key, [], beliefs, seq, fallback).value,
    by,
  };
}

/** The before `viewers` saw, from what the event kept (believedAt): the holder's who knew of the latest change. */
export function keptBefore(
  b: Believed,
  viewers: readonly string[],
): Scalar | null {
  let best: Belief | null = null;
  for (const v of viewers) {
    const mine = Object.hasOwn(b.by, v) ? b.by[v] : undefined;
    if (mine && (best === null || mine.at > best.at)) best = mine;
  }
  return best === null ? b.first : best.value;
}

/**
 * The open facts of an entity as `viewers` believe them (the belief rule for changed facts): for
 * a fact `bardo set` changed, the value of the latest change any viewer saw or was told of (see
 * believedValue); when none of them knows of a change, the value from before the first one,
 * absent if there was none. A fact no set changed is as it is. The GM view is the truth.
 */
export function believedFacts(
  e: Entity,
  viewers: readonly string[],
  history: ReadonlyMap<string, readonly Seen[]>,
  claims: readonly Claim[] = [],
): Record<string, Scalar> {
  const out: Record<string, Scalar> = { ...e.header.facts };
  const prefix = `${e.header.id}#`;
  for (const [k, seen] of history) {
    if (!k.startsWith(prefix) || seen.length === 0) continue;
    const key = k.slice(prefix.length);
    // progress is a clock's value, never an entity's fact: an older campaign's entity that shares
    // a clock's id never reads it (review m11 P2-4)
    if (key === PROGRESS_KEY) continue;
    const value = believedValue(
      e.header.id,
      key,
      viewers,
      { facts: history, claims },
      Number.POSITIVE_INFINITY,
      null,
    );
    if (value === null) delete out[key];
    else out[key] = value;
  }
  return out;
}

/**
 * The value `viewers` believed a fact held just before set event `seq` changed it: what a
 * player view shows as its "before", never the file's truth, which may be a change they did not
 * see (a `--gm` set, or one made where none of them was). The change's own `before` stands only
 * when no earlier change of the fact is in the log: it is the value as first made. A set
 * that kept what its viewers believed (FactChange.believed) is read from that.
 */
export const believedBefore = (
  beliefs: Beliefs,
  viewers: readonly string[],
  entityId: string,
  c: FactChange,
  seq: number,
): Scalar | null =>
  c.believed
    ? keptBefore(c.believed, viewers)
    : believedValue(entityId, c.key, viewers, beliefs, seq, c.before);

/** The beliefs of the events `events` and the claims `claims` (see Beliefs). */
export const beliefsOf = (
  events: readonly EventLine[],
  claims: readonly Claim[],
): Beliefs => ({ facts: factHistory(events), claims });
