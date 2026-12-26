import { WAY_CROSSINGS, WAY_KINDS } from "../../entity/entityFile.ts";
import { BROKEN, GEAR_KEYS } from "../../entity/inventory.ts";
import { isRecord } from "../../guards.ts";
import { bondLine, bondReasonPublic } from "../../playerView/bonds.ts";
import { exitWords } from "../../world/ways.ts";
import { changeText, factChangesOf, openSummary } from "../factChanges.ts";
import {
  type CounterData,
  conditionEventChanges,
  counterEventChanges,
  endedChanges,
  type HeldChange,
  type Unread,
} from "../heldChanges.ts";
import { conditionWords, counterChangeWords } from "../heldText.ts";
import {
  actions,
  any,
  ENTITIES,
  endedSeen,
  gmReasonOut,
  hidden,
  idList,
  ifWitnessed,
  kind,
  mine,
  nameIn,
  str,
  summary,
  withEnded,
} from "./shared.ts";
import type { Data, PlayerSummary, StandIn } from "./types.ts";

/** The words of an exit as the log holds it: a field of the wrong shape, from a hand edit, is left out. */
const wayOf = (x: Record<string, unknown>) => {
  const kind = WAY_KINDS.find((k) => k === x.kind);
  const crossing = WAY_CROSSINGS.find((c) => c === x.crossing);
  return {
    minutes: typeof x.minutes === "number" ? x.minutes : null,
    ...(kind ? { kind } : {}),
    ...(crossing ? { crossing } : {}),
  };
};

/** An exit's change as a view reads it: `The way from The Inn now leads to The Mill (20 min, trail)`. */
const exitSeen = (s: PlayerSummary<Data>) => {
  const name = nameIn(s);
  const { data } = s;
  const first = Array.isArray(data.exits) ? data.exits[0] : undefined;
  const words =
    data.action !== "remove" && isRecord(first) ? exitWords(wayOf(first)) : "";
  const verb =
    data.action === "remove"
      ? "no longer leads"
      : data.action === "add"
        ? "now leads"
        : "changed: it leads";
  const reason =
    typeof data.reason === "string" && data.reason !== ""
      ? ` (${data.reason})`
      : "";
  return `The way from ${name(String(data.from))} ${verb} to ${name(String(data.to))}${data.both === true ? " and back" : ""}${words ? ` (${words})` : ""}${reason}`;
};

/**
 * A counter change as a player view sees it: by those whose counter it is (a party character's
 * own, or a thing one of them carries), from the value the party believed (a --gm change is not
 * theirs). An NPC's or another thing's counters are the GM's: a change by hand shows no line, not
 * even to those there, but that it took its holder out of the fight in front of them.
 */
function counterSeen(s: PlayerSummary<Data>): string | StandIn | null {
  const line = counterLine(s);
  // the durations in rounds a defeat ended, as the view saw them end
  const ended = endedSeen(s);
  if (line === null || ended === "") return line;
  return typeof line === "string"
    ? `${line}${ended}`
    : { ...line, summary: `${line.summary}${ended}` };
}
function counterLine(s: PlayerSummary<Data>): string | StandIn | null {
  const data: Unread<CounterData> = s.data;
  const e = {
    ...s.e,
    summary: typeof data.shown === "string" ? data.shown : s.e.summary,
  };
  const id = str(data.id);
  const key = str(data.name);
  if (id === null || key === null) return ifWitnessed(s);
  const name = nameIn(s)(id);
  // a thing worn down to broken, or mended, is a condition those there see (the items module)
  const wore =
    data.broke === true
      ? `${name} is now ${BROKEN}`
      : data.mended === true
        ? `${name} is no longer ${BROKEN}`
        : null;
  // the fall is seen, the counter that caused it is not
  if (!s.witnessed(data.witnesses))
    return data.defeated === true && s.witnessed(data.present)
      ? {
          command: "fight",
          summary: `${name} is defeated and out of the fight`,
          names: [id],
        }
      : wore !== null && s.witnessed(data.present)
        ? { command: "condition", summary: wore, names: [id] }
        : null;
  const truth = typeof data.before === "number" ? data.before : null;
  const before = s.counterBefore(id, key, truth);
  if (data.secret === true || before === truth) return e.summary;
  const reason = typeof data.reason === "string" ? ` (${data.reason})` : "";
  return `${name}: ${key} ${before === null ? "set" : before} to ${String(data.after)}${reason}${data.defeated === true ? `; ${name} is defeated and out of the fight` : ""}${wore === null ? "" : `; ${wore}`}`;
}

/**
 * A condition change as a player view sees it: only by those who saw it, and worded from what
 * the view believed before it, so it never tells of a change the view did not see ("still").
 */
function conditionSeen(s: PlayerSummary<Data>): string | null {
  const { data } = s;
  if (!s.witnessed(data.witnesses)) return null;
  const id = str(data.id);
  const key = str(data.name);
  if (id === null || key === null) return s.e.summary;
  const add = data.op === "add";
  const lasts = typeof data.lasts === "string" && add ? data.lasts : null;
  return conditionWords(nameIn(s)(id), key, s.knew(id, key), add, lasts);
}

/** The counters an advance changed: a party character's alone, which are the party's. */
const advanceCounters = (d: Data): HeldChange[] =>
  d.party === true && typeof d.id === "string" && Array.isArray(d.counters)
    ? d.counters.flatMap((c): HeldChange[] =>
        isRecord(c) && typeof c.name === "string" && typeof c.after === "number"
          ? [
              {
                kind: "counter",
                holder: d.id as string,
                key: c.name,
                before: typeof c.before === "number" ? c.before : null,
                after: c.after,
                gm: false,
              },
            ]
          : [],
      )
    : [];
const secretCounterOf = (d: Data, name: string) =>
  Array.isArray(d.counters) &&
  d.counters.some((c) => isRecord(c) && c.name === name && c.secret === true);

/**
 * An advance as a player view sees it: a party character's level and counters from what the view
 * believed, with the reason; an NPC's counters are the GM's, so only the facts those there saw.
 */
function advanceSeen(s: PlayerSummary<Data>): string | null {
  const { data } = s;
  const id = str(data.id);
  if (id === null || !s.witnessed(data.witnesses)) return null;
  const party = data.party === true;
  const parts: string[] = [];
  if (party)
    for (const c of advanceCounters(data)) {
      const before = s.counterBefore(id, c.key, c.before as number | null);
      parts.push(
        counterChangeWords(
          c.key,
          before,
          typeof c.after === "number" ? c.after : 0,
          secretCounterOf(data, c.key),
        ),
      );
    }
  const facts = factChangesOf(data)
    .filter((c) => !c.secret)
    .map((c) => ({ ...c, before: s.before(id, c) }))
    .filter((c) => c.before !== c.after);
  for (const c of facts) parts.push(changeText(c.key, c.before, c.after));
  if (parts.length === 0) return null;
  const name = nameIn(s)(id);
  const reason =
    party && typeof data.reason === "string" ? ` (${data.reason})` : "";
  return party
    ? `${name} ${data.secretLevel === true ? "advanced" : `reached level ${String(data.level)}`}: ${parts.join("; ")}${reason}`
    : `${name}: ${parts.join("; ")}`;
}

/**
 * A give as a player view sees it, built from its data and what the view perceived, never from
 * the GM's summary: the thing as the view names it, where it went, a container
 * it came out of or went into only when a viewer perceived that container then, the force and
 * the reason (the GM's but where a party character gives or gets it), and the ends it saw. An
 * event written before Bardo recorded these reads as its summary did.
 */
function giveSeen(s: PlayerSummary<Data>): string | null {
  const { data } = s;
  if (!s.witnessed(data.witnesses)) return null;
  const id = str(data.id);
  const to = str(data.to);
  if (typeof data.whole !== "boolean" || id === null || to === null)
    return gmReasonOut(s, withEnded(s), data.from, data.to);
  const name = nameIn(s);
  const what =
    data.whole && data.single === true
      ? name(id)
      : `${String(data.count)} × ${name(id)}`;
  const into = str(data.into);
  const where =
    into === null
      ? `to ${name(to)}`
      : s.witnessed(data.intoSeen)
        ? `into ${name(into)}`
        : "away";
  const outOf = str(data.outOf);
  const from =
    outOf !== null && s.witnessed(data.outOfSeen)
      ? ` out of ${name(outOf)}`
      : "";
  const forced = data.forced === true ? " [forced]" : "";
  const why =
    typeof data.reason === "string" && data.reason !== ""
      ? ` (${data.reason})`
      : "";
  return gmReasonOut(
    s,
    `${what} went ${where}${from}${forced}${why}${endedSeen(s)}`,
    data.from,
    data.to,
  );
}

/** Equipping as a player view sees it, built from its data. */
function equipSeen(s: PlayerSummary<Data>): string | null {
  const { data } = s;
  if (!s.witnessed(data.witnesses)) return null;
  const who = str(data.who);
  const id = str(data.id);
  if (who === null || id === null) return s.e.summary;
  const name = nameIn(s);
  const slot = str(data.slot);
  return data.action === "unequip"
    ? `${name(who)} unequipped ${name(id)}`
    : `${name(who)} equipped ${name(id)}${slot === null ? "" : ` (${slot})`}`;
}

// M14: a way between places. A public one's change is seen by those at either end; a hidden
// one's by nobody (world/ways.ts).
export const exitSpec = kind<Data>({
  command: "exit",
  action: "*",
  module: "core",
  gate: "build",
  writes: ["places"],
  parse: any,
  player: (s) =>
    s.data.gm !== true && s.witnessed(s.data.witnesses)
      ? gmReasonOut(s, exitSeen(s))
      : null,
});

export const addSpec = kind({
  command: "add",
  action: "*",
  module: "core",
  gate: "build",
  writes: [...ENTITIES, "config", "knowledge"],
  parse: any,
  player: hidden,
});

export const counterSpec = kind<Data>({
  command: "counter",
  action: "*",
  module: "core",
  gate: "creation",
  creation: (d: Unread<CounterData>, party) =>
    d.set === true && mine(party)(d.id),
  writes: ENTITIES,
  parse: any,
  player: counterSeen,
  held: (d) => [...counterEventChanges(d), ...endedChanges(d)],
  handChange: true,
  unrecorded: (d: Unread<CounterData>) => !Array.isArray(d.present),
});

export const conditionSpec = kind<Data>({
  command: "condition",
  action: "*",
  module: "core",
  gate: "creation",
  // Closing or opening a container builds the scene, as adding it does.
  creation: (d, party) => mine(party)(d.id) || d.container === true,
  // a reveal teaches its witnesses, in their knowledge files
  writes: [...ENTITIES, "knowledge"],
  parse: any,
  player: conditionSeen,
  held: conditionEventChanges,
  handChange: true,
});

// Character creation by the campaign's rule: a party character's making is the party's. The
// placing of its rolled values is a change of its facts, seen as a set's.
export const createSpecs = actions<Data>(
  ["make", "assign"],
  {
    command: "create",
    module: "core",
    gate: "build",
    writes: [...ENTITIES, "config", "knowledge"],
    parse: any,
    player: summary,
  },
  {
    assign: {
      facts: factChangesOf,
      player: ({ data, witnessed, before }) =>
        witnessed(data.witnesses) &&
        typeof data.name === "string" &&
        typeof data.id === "string"
          ? openSummary(
              data.name,
              factChangesOf(data)
                .map((c) => ({ ...c, before: before(data.id as string, c) }))
                .filter((c) => c.before !== c.after),
            )
          : null,
    },
  },
);

// An advance by the campaign's rule: a party character's level and counters are the party's,
// an NPC's the GM's; its facts (stats, abilities) show to those there, as a set's.
export const advanceSpec = kind<Data>({
  command: "advance",
  action: "*",
  module: "core",
  gate: "play",
  writes: ENTITIES,
  parse: any,
  facts: factChangesOf,
  held: advanceCounters,
  player: advanceSeen,
});

export const setSpec = kind<Data>({
  command: "set",
  action: "*",
  module: "core",
  gate: "creation",
  // Character creation: facts of a party character, and the value and rarity of the starting
  // gear one of them carries.
  creation: (d, party) =>
    mine(party)(d.id) ||
    (mine(party)(d.carrier) &&
      (Array.isArray(d.keys)
        ? d.keys
        : factChangesOf(d).map((c) => c.key)
      ).every((k) => typeof k === "string" && GEAR_KEYS.includes(k))),
  // a reveal teaches its witnesses, in their knowledge files
  writes: [...ENTITIES, "knowledge"],
  parse: any,
  facts: factChangesOf,
  // The open changes only, and only to those who saw them; a secret change shows to nobody.
  // Each from the value the view believed, never one it did not see (a --gm or unseen change);
  // a change to what the view believed already is none to it.
  player: ({ data, witnessed, before }) =>
    witnessed(data.witnesses) &&
    typeof data.name === "string" &&
    typeof data.id === "string"
      ? openSummary(
          data.name,
          factChangesOf(data)
            .map((c) => ({ ...c, before: before(data.id as string, c) }))
            .filter((c) => c.secret || c.before !== c.after),
        )
      : null,
});

// A bond is a fact of its holder: only its open changes, to those who saw them, each from what
// the view believed (as a set's); its reason when it is held by or toward the party's.
export const bondSpec = kind<Data>({
  command: "bond",
  action: "*",
  module: "core",
  gate: "build",
  writes: [...ENTITIES],
  parse: any,
  facts: factChangesOf,
  player: ({ data, witnessed, before, lens }) => {
    if (!witnessed(data.witnesses) || typeof data.id !== "string") return null;
    const id = data.id;
    const toward = typeof data.toward === "string" ? data.toward : null;
    return bondLine(
      lens.display(id).name,
      toward === null ? "the party" : lens.display(toward).name,
      factChangesOf(data).map((c) => ({ ...c, before: before(id, c) })),
      typeof data.reason === "string" &&
        bondReasonPublic(id, toward, lens.party)
        ? data.reason
        : null,
    );
  },
});

// A profile is the GM's: a party character's is the party's to read, every other no player
// view's. It is not something happening in the story.
export const profileSpec = kind<Data>({
  command: "profile",
  action: "*",
  module: "core",
  gate: "build",
  writes: [...ENTITIES],
  parse: any,
  story: false,
  // its fields' names are no word a player view prints (a secret may be "goal")
  player: ({ data, lens }) =>
    data.party === true && typeof data.id === "string"
      ? `${lens.display(data.id).name}'s profile changed`
      : null,
});

export const giveSpec = kind<Data>({
  command: "give",
  action: "*",
  actors: (d) => idList(d.from),
  module: "core",
  gate: "creation",
  // Character creation: a starting thing given to a party character, not by force. A starting
  // thing lies at a place or is a party character's already; never an NPC's. One lying nowhere
  // needs --force, which is not creation: it is added --at the character instead.
  // Into or out of a container, the one who holds it, or where it lies, stands for it.
  creation: (d, party) =>
    mine(party)(d.toHolder ?? d.to) &&
    d.forced !== true &&
    (d.fromKind === "place" || mine(party)(d.fromHolder ?? d.from)),
  // a part split off keeps what its holders knew of the stack
  writes: ["things", "knowledge"],
  parse: any,
  // and the durations in rounds a thing given away from the fight held, ended in it
  player: giveSeen,
  // a container the view did not perceive is named in no line of it
  unnamed: (s) => [
    ...(str(s.data.into) !== null && !s.witnessed(s.data.intoSeen)
      ? idList(s.data.to)
      : []),
  ],
  held: endedChanges,
  // a part split off a stack, unless it joined a stack already there
  derives: (d) => {
    const from = str(d.thing);
    const to = str(d.id);
    return from !== null && to !== null && from !== to && d.merged !== true
      ? { from, to }
      : null;
  },
});

// A thing worn or held ready, or put away: those who perceive its wearer see it.
export const equipSpecs = actions<Data>(["equip", "unequip"], {
  command: "equip",
  module: "core",
  gate: "play",
  writes: ["things"],
  parse: any,
  player: equipSeen,
  actors: (d) => idList(d.who),
});
