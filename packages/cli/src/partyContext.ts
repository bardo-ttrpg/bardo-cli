import {
  defaultEngine,
  eventContext,
  knownSets,
  namedInLog,
  parseEngine,
  sightLogOf,
  standingAt,
} from "@bardo/core";
import { Effect } from "effect";
import { calendarOf } from "./calendar.ts";
import { checkPartyLens } from "./lens.ts";
import type { Store } from "./store.ts";

export interface PartyContext {
  readonly shown: {
    readonly entities: number;
    readonly claims: number;
    readonly events: number;
  } | null;
  readonly paths: ReadonlySet<string>;
  readonly ids: ReadonlySet<string>;
  readonly hidden: RegExp | null;
  readonly tables: ReadonlySet<string>;
  /** What the party's events and claims name, and where its characters stand: known without any file. */
  readonly named: ReadonlySet<string>;
  /** The numbers of the events the party saw a line of. */
  readonly seen: ReadonlySet<number>;
}
export const NO_PARTY: PartyContext = {
  shown: null,
  paths: new Set(),
  ids: new Set(),
  hidden: null,
  tables: new Set(),
  named: new Set(),
  seen: new Set(),
};

const hiddenTerms = (
  all: ReadonlyMap<
    string,
    {
      readonly header: {
        readonly name: string;
        readonly aliases?: readonly string[];
      };
    }
  >,
  ids: ReadonlySet<string>,
) => {
  const terms = [...all]
    .filter(([id]) => !ids.has(id))
    .flatMap(([id, e]) => [
      id,
      id.replace(/-/g, " "),
      e.header.name,
      ...(e.header.aliases ?? []),
    ])
    .filter((t) => t.length >= 1)
    .map((t) => t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return terms.length === 0
    ? null
    : new RegExp(
        `(?<![\\p{L}\\p{N}])(?:${terms.join("|")})(?![\\p{L}\\p{N}])`,
        "iu",
      );
};

/** A file that does not read, of an entity the party's own events, claims or characters name. */
export const unreadKnown = (path: string | undefined, ctx: PartyContext) => {
  const m = /^(?:characters|npcs|places|things)\/([^/]+)\.md$/.exec(path ?? "");
  return m !== null && ctx.named.has(m[1] ?? "");
};

export const partyContext = (store: Store) =>
  Effect.gen(function* () {
    // a file the store refuses is read as absent: the party's counts are those of the rest
    const party = yield* checkPartyLens(store);
    const config = yield* Effect.result(store.config);
    if (party === null) return NO_PARTY;
    const logs = yield* Effect.result(store.logs);
    if (logs._tag === "Failure")
      return { ...NO_PARTY, hidden: hiddenTerms(party.entities, new Set()) };
    const { clock } = parseEngine(yield* store.state) ?? defaultEngine;
    const { calendar } = yield* calendarOf(store);
    const claims = party.claims.filter(
      (c) => party.lens.viewers.includes(c.holder) && !c.gmOnly,
    );
    const events = logs.success.events.lines;
    const standing = standingAt(party.entities, calendar, clock);
    const { known, nameOnly } = knownSets(
      {
        entities: standing,
        events,
        context: eventContext(events, claims),
        claims,
      },
      party.lens,
    );
    // the party's event count: only the events it saw a line of (#96), as its history numbers
    // them, with all of its claims read for old events, as partySightLog does (commands/shared.ts)
    const thatLog = sightLogOf(party.lens, {
      events,
      dice: logs.success.dice.lines,
      claims: party.claims,
    });
    const ids = new Set([...known].filter((id) => !nameOnly.has(id)));
    return {
      shown: {
        entities: known.size,
        claims: claims.length,
        events: thatLog.filter((e) => e.sight.line !== null).length,
      },
      ids,
      paths: new Set(
        [...ids].flatMap((id) => {
          const e = standing.get(id);
          return e ? [e.path] : [];
        }),
      ),
      hidden: hiddenTerms(party.entities, ids),
      tables: new Set<string>(),
      seen: new Set(
        thatLog.filter((e) => e.sight.line !== null).map((e) => e.seq),
      ),
      named: new Set([
        ...(config._tag === "Success" ? config.success.party : []),
        ...namedInLog(thatLog),
        ...claims.flatMap((c) =>
          c.about.kind === "place" || c.about.kind === "name"
            ? [c.about.id]
            : [],
        ),
        ...party.lens.viewers.flatMap((v) => {
          const at = party.entities.get(v)?.header.at;
          return at === null || at === undefined ? [] : [at];
        }),
      ]),
    } satisfies PartyContext;
  });

/**
 * Which unreadable entity files a party command may read past: those the party may not see, by
 * the very rule check's party view uses (unreadKnown). When that view cannot be built, none.
 */
export const hiddenUnread = (store: Store) =>
  Effect.map(Effect.result(partyContext(store)), (r) => {
    const ctx = r._tag === "Success" ? r.success : NO_PARTY;
    return (rel: string, id: string) =>
      ctx.shown !== null && !unreadKnown(rel, ctx) && !ctx.named.has(id);
  });
