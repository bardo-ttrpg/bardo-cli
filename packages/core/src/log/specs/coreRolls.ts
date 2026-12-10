import { isRecord } from "../../guards.ts";
import { endedChanges, rollEventChanges } from "../heldChanges.ts";
import { effectWords, endedWords } from "../heldText.ts";
import { rollPerceives, SOMEONE } from "../perceived.ts";
import {
  aboutParty,
  actions,
  any,
  ENTITIES,
  gmReasonOut,
  hidden,
  idList,
  kind,
  mine,
  nameIn,
} from "./shared.ts";
import type { Data, PlayerSummary } from "./types.ts";

/**
 * A forced roll's line: its reason is the GM's note whoever the roll is about, so the view reads
 * `[forced]` in its place (the reason closes the line, as the roll writes it).
 */
const forcedOut = (
  s: PlayerSummary<unknown>,
  line: string,
  ...about: unknown[]
): string => {
  const { reason } = s.e.data as Data;
  const why = typeof reason === "string" && reason !== "" ? ` (${reason})` : "";
  const bare =
    why !== "" && line.endsWith(why) ? line.slice(0, -why.length) : line;
  return `${gmReasonOut(s, bare, ...about)} [forced]`;
};

/** Dice and numbers only: what rolling a stat needs (no named stat, no success pool, no check). */
const RAW_DICE =
  /^\s*(?:\d{0,3}d\d{1,4}(?:k[hl]\d{1,3})?|\d{1,4})(?:\s*[+-]\s*(?:\d{0,3}d\d{1,4}(?:k[hl]\d{1,3})?|\d{1,4}))*\s*$/i;

interface RollData {
  readonly who: unknown;
  readonly vs: unknown;
  readonly target: unknown;
  readonly check: unknown;
  readonly expr: unknown;
  readonly gm: unknown;
}

/** The conditions a check's effects added, as `<holder>#<condition>`: its line shows each. */
const gainedIn = (fx: Readonly<Record<string, unknown>>) =>
  new Set(
    (Array.isArray(fx.applied) ? fx.applied : []).flatMap((a) =>
      isRecord(a) &&
      a.kind === "condition" &&
      a.op === "add" &&
      typeof a.who === "string" &&
      typeof a.condition === "string"
        ? [`${a.who}#${a.condition}`]
        : [],
    ),
  );

/**
 * Whom a roll's line names to the view: a person (its roller, opponent, target, an effect's
 * holder) only when one of its viewers perceived them as the roll was made (rollPerceives).
 */
const perceives = (s: PlayerSummary<unknown>) => (id: unknown) =>
  typeof id === "string" && rollPerceives(s.e.data, s.lens.viewers, id);

/**
 * A roll's line without the people the view did not perceive at it: whom it is about (` about
 * <name>` right after its dice, or after its sides) is left out, and a roller or an opponent
 * reads `someone`, as its winner does.
 */
const sidesOut = (s: PlayerSummary<RollData>, line: string): string => {
  const { targetName, winner } = s.e.data;
  const { who, vs, target } = s.data;
  const sees = perceives(s);
  let out =
    typeof targetName === "string" &&
    typeof target === "string" &&
    !sees(target)
      ? line.replace(` about ${targetName}`, () => "")
      : line;
  const hidden = (id: unknown): id is string =>
    typeof id === "string" && !sees(id);
  const roller = hidden(who) ? SOMEONE : who;
  if (hidden(who) && out.startsWith(`${who} `))
    out = `${SOMEONE}${out.slice(who.length)}`;
  if (hidden(vs))
    out = out.replace(
      `${String(roller)} vs ${vs}`,
      () => `${String(roller)} vs ${SOMEONE}`,
    );
  const won = winner === "attacker" ? who : winner === "defender" ? vs : null;
  if (typeof vs === "string" && hidden(won))
    out = out.replace(`, ${won} wins`, () => `, ${SOMEONE} wins`);
  return out;
};

/** A check's effects without those on someone the view did not perceive at it: it reads none of them. */
const perceivedEffects = (
  s: PlayerSummary<RollData>,
  fx: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> => {
  const sees = perceives(s);
  return {
    ...fx,
    applied: (Array.isArray(fx.applied) ? fx.applied : []).filter(
      (a) => isRecord(a) && sees(a.who),
    ),
    defeated: (Array.isArray(fx.defeated) ? fx.defeated : []).filter(sees),
  };
};

/**
 * The people of a roll its line does not name: a roller or an opponent the view did not perceive
 * at it, and a target it did not perceive. A hidden target it perceived is named only as an
 * effect's holder: its shown-as as whom the roll is about names no one, since the view cannot
 * tell it from another's.
 */
const unnamedSides = (s: PlayerSummary<RollData>): readonly string[] => {
  const sees = perceives(s);
  const { who, vs, target: t } = s.data;
  const out = [who, vs].filter(
    (id): id is string => typeof id === "string" && !sees(id),
  );
  if (typeof t !== "string" || t === who || t === vs) return out;
  if (!sees(t)) return [...out, t];
  if (s.lens.display(t).id !== undefined) return out;
  const fx = s.e.data.effects;
  const held =
    isRecord(fx) && Array.isArray(fx.applied)
      ? fx.applied.some((a) => isRecord(a) && a.who === t)
      : false;
  return held ? out : [...out, t];
};

/**
 * A check as a player view sees it: its effects worded by the belief rule (heldText.ts), from
 * `effects.head`, the summary before them; one without effects as it is. Its people are named as
 * sidesOut says, and an effect on someone the view did not perceive shows no line.
 */
function checkSeen(s: PlayerSummary<RollData>): string {
  const fx = s.e.data.effects;
  const forced = s.e.data.forced === true;
  if (!isRecord(fx) || typeof fx.head !== "string")
    return (forced ? forcedOut : gmReasonOut)(
      s,
      sidesOut(s, s.e.summary),
      s.data.who,
      s.data.vs,
      s.data.target,
    );
  const shown = perceivedEffects(s, fx);
  const lines = effectWords(shown, {
    name: nameIn(s),
    counterBefore: s.counterBefore,
    knew: s.knew,
  });
  const reason = s.e.data.reason;
  const about = [s.data.who, s.data.vs, s.data.target];
  const why = forced
    ? " [forced]"
    : typeof reason === "string" && aboutParty(s, ...about)
      ? ` (${reason})`
      : "";
  // and what a defeat it made ended, as the view saw it end: what the view knew of before, or a
  // condition this same line shows it gain (review m10-fixes-9 P3-1)
  const gained = gainedIn(shown);
  return `${gmReasonOut(s, sidesOut(s, fx.head), ...about)}${lines.length ? `; ${lines.join("; ")}` : ""}${endedWords(s.e.data.ended, (h, c, w, told) => (s.knew(h, c, told) || gained.has(`${h}#${c}`)) && s.witnessed(w), nameIn(s))}${why}`;
}

export const rollSpec = kind<RollData>({
  command: "roll",
  action: "*",
  actors: (d) => idList([d.who, d.vs]),
  module: "core",
  gate: "creation",
  // A plain roll of raw dice, by nobody or a party character, with no check and nobody opposed.
  creation: (d, party) =>
    (d.check === undefined || d.check === null) &&
    (d.vs === undefined || d.vs === null) &&
    typeof d.expr === "string" &&
    RAW_DICE.test(d.expr) &&
    (d.who === undefined || d.who === null || mine(party)(d.who)),
  // A check's effects change the counters and conditions of its sides.
  writes: ["session-log", ...ENTITIES],
  parse: (d) => ({
    who: d.who,
    vs: d.vs,
    target: d.target,
    check: d.check,
    expr: d.expr,
    gm: d.gm,
  }),
  // A GM-only roll (--gm) shows to no player view, whoever rolled it or was its target. A
  // check shows to its sides and to those who stood where they were (`seen`). A plain roll
  // forced out of its target's reach (`far`) is the GM's to the target's views.
  player: (s) =>
    s.data.gm !== true &&
    (s.seen(s.data.who) ||
      s.seen(s.data.vs) ||
      (s.e.data.far !== true && s.seen(s.data.target)) ||
      s.witnessed(s.e.data.seen))
      ? checkSeen(s)
      : null,
  unnamed: unnamedSides,
  story: false,
  held: (d) => [...rollEventChanges(d), ...endedChanges(d)],
});

export const tableSpecs = actions<Data>(
  ["add", "roll"],
  {
    command: "table",
    module: "core",
    gate: "build",
    writes: ["table"],
    parse: any,
    player: hidden,
  },
  {
    // Rolling on a table plays, except as character creation: for a party character, not GM-only.
    roll: {
      gate: "creation",
      creation: (d, party) => d.gm !== true && mine(party)(d.who),
      writes: [],
      // Like a roll: a GM-only one shows to no player view; another to those who saw it (`seen`:
      // its roller and who perceived them), without the GM's reason when it is about no party character.
      player: (s) =>
        s.data.gm !== true && (s.seen(s.data.who) || s.witnessed(s.data.seen))
          ? gmReasonOut(s, s.e.summary, s.data.who)
          : null,
      actors: (d) => idList(d.who),
      story: false,
    },
  },
);
