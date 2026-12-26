import { isRefusal, type Refusal, refuse, type Warning } from "../errors.ts";
import { type EventLine, undoneSeqs } from "../log/events.ts";
import {
  badLine,
  engineOf,
  type Plan,
  plan,
  rollIdFor,
  validLine,
} from "../plan.ts";
import type { Rng } from "../rng.ts";
import type { CalendarDef } from "../time/calendar.ts";
import { presentAt } from "../world/perception.ts";
import type { CommitContext, Entity } from "../world.ts";
import { rollTable, type TablePick, type TableRollIssue } from "./roll.ts";
import {
  diceNotation,
  GM_TABLE,
  isGmTableText,
  isTableId,
  MAX_TABLE_DEPTH,
  MAX_TABLE_ROLLS,
  type Table,
  type TableParse,
  tableIssueText,
  tableRefs,
  worstRolls,
} from "./table.ts";

/** tables/<id>.md as the CLI read it: its text and parse, or null when there is none. */
export type TableLookup = {
  readonly text: string;
  readonly parse: TableParse;
  /** The log made it with --gm (table add --gm), whatever the file says now. */
  readonly gmLogged?: boolean;
} | null;

/** The ids of the tables the log made with --gm: GM-only even after the file is broken or deleted. */
export const gmLoggedTables = (
  events: readonly EventLine[],
): ReadonlySet<string> =>
  new Set(
    events.flatMap((e) =>
      e.command === "table" &&
      e.data.action === "add" &&
      e.data.gm === true &&
      typeof e.data.table === "string"
        ? [e.data.table]
        : [],
    ),
  );

/** Whether a table file is GM-only: the log made it with --gm, or its header says so (isGmTableText). */
export const isGmTableFile = (f: NonNullable<TableLookup>): boolean =>
  f.gmLogged === true || isGmTableText(f.text);

/** Every table file of the campaign by id, as read (a file that does not read is still listed). */
export type TableFiles = ReadonlyMap<string, NonNullable<TableLookup>>;

/** The tables of `files` that read, by id. */
export const readTables = (files: TableFiles): Map<string, Table> =>
  new Map(
    [...files.entries()].flatMap(([id, f]) =>
      f.parse.ok && f.parse.table.id === id
        ? [[id, { ...f.parse.table, gm: isGmTableFile(f) }]]
        : [],
    ),
  );

/** The table `id`, or why it cannot be rolled or shown; a party view's refusal never names a GM-only one. */
export function tableOf(
  id: string,
  files: TableFiles,
  gm: boolean,
): Table | Refusal {
  if (!isTableId(id))
    return refuse("UNKNOWN_TABLE", `“${id}” is not a table id.`);
  const file = files.get(id);
  // a GM-only table reads as no table to a party view (issue #137)
  const f = file && !gm && isGmTableFile(file) ? undefined : file;
  if (!f)
    return refuse(
      "UNKNOWN_TABLE",
      `No table has the id “${id}” (no file tables/${id}.md).`,
      `List the tables with bardo table, write one with bardo table add, or copy a starter table (bardo table add <id> --from starter:<name>).${gm ? "" : " A GM-only table is rolled or shown with --gm, never to the player."}`,
    );
  const named = `tables/${id}.md`;
  const fix = "Fix the file by hand, then run bardo check --accept.";
  if (!f.parse.ok)
    return refuse(
      "BAD_FILE",
      `${named} does not read: ${tableIssueText(f.parse.issue)}${f.parse.line ? ` (line ${f.parse.line})` : ""}.`,
      fix,
    );
  if (f.parse.table.id !== id)
    return refuse("BAD_FILE", `${named} names a different id.`, fix);
  return f.parse.table;
}

/** Every table `t` names, and the ones those name, once each. */
export function reachable(
  t: Table,
  tables: ReadonlyMap<string, Table>,
): Table[] {
  const out = new Map<string, Table>();
  const walk = (x: Table) => {
    for (const id of tableRefs(x)) {
      const next = tables.get(id);
      if (next && !out.has(id) && next.id !== t.id) {
        out.set(id, next);
        walk(next);
      }
    }
  };
  walk(t);
  return [...out.values()];
}

/**
 * A table drawn from as a deck: the copies of each entry not drawn since the last reshuffle (an
 * entry's weight is its copies; cards are told apart by their text, so reordering the file keeps
 * the deck). Public and --gm draws are two decks, so no GM draw shows in the party's.
 */
function deckOf(
  t: Table,
  events: readonly EventLine[],
  gm: boolean,
  reshuffle: boolean,
) {
  const undone = undoneSeqs(events);
  let shuffles = 0;
  let drawn: string[] = [];
  for (const e of events) {
    const d = e.data;
    if (
      e.command !== "table" ||
      d.draw !== true ||
      d.table !== t.id ||
      (d.gm === true) !== gm ||
      e.undoes !== null ||
      undone.has(e.seq)
    )
      continue;
    // a reshuffle of an untouched deck is no new one, or undo and --reshuffle would re-roll unseen
    if (d.reshuffle === true && drawn.length) {
      shuffles++;
      drawn = [];
    }
    if (Array.isArray(d.drawn))
      drawn.push(...d.drawn.filter((x) => typeof x === "string"));
  }
  if (reshuffle && drawn.length) {
    shuffles++;
    drawn = [];
  }
  const count = drawn.length;
  const left = t.entries.map((e) => {
    let copies = e.weight;
    for (let i = drawn.indexOf(e.text); copies > 0 && i >= 0; copies--) {
      drawn.splice(i, 1);
      i = drawn.indexOf(e.text);
    }
    return copies;
  });
  return { left, label: `deck ${shuffles + 1}, after ${count}` };
}

export interface TableRollInput {
  /** Draw without replacement; with `reshuffle`, from the whole deck again. */
  readonly draw?: boolean;
  readonly reshuffle?: boolean;
  readonly id: string;
  readonly count: number;
  readonly who: string | null;
  readonly reason: string | null;
  readonly gm: boolean;
}

/** One pick as an output shows it: the roll, its total, the entry with its placeholders filled in. */
export interface PickView {
  readonly pickRoll: string;
  readonly pickTotal: number;
  readonly pickText: string;
  readonly pickNested: readonly PickView[];
  readonly tableId: string;
}

export interface TableRollOutput {
  readonly tableId: string;
  readonly tableName: string;
  readonly tableDice: string;
  readonly gm: boolean;
  readonly who: string | null;
  readonly reason: string | null;
  readonly tablePicks: readonly PickView[];
  /** After a draw: the cards still in the deck. */
  readonly deckLeft?: number;
}

export const pickView = (p: TablePick): PickView => ({
  pickRoll: p.roll,
  pickTotal: p.total,
  pickText: p.text,
  pickNested: p.nested.map(pickView),
  tableId: p.table,
});

export const MAX_TABLE_COUNT = 20;

/**
 * TABLE_COUNT_LIMITED: one roll on the table can make so many rolls that --count must stay low.
 * `id` null: a GM-only table in a party view, which never names it.
 */
export const countLimitedWarning = (
  id: string | null,
  limit: number,
): Warning => ({
  code: "TABLE_COUNT_LIMITED",
  message: `One roll on ${id ?? "it"} can make many rolls (its inline dice and the tables it names), so bardo table roll ${id ?? "<id>"} takes --count ${limit} at most: an event makes at most ${MAX_TABLE_ROLLS} rolls.`,
});

/** The largest --count table `t` can be rolled with: fewer than MAX_TABLE_COUNT when its rolls are many. */
export function tableCountLimit(
  t: Table,
  tables: ReadonlyMap<string, Table>,
): number {
  const w = worstRolls(t.id, (id) =>
    id === t.id ? t : (tables.get(id) ?? null),
  );
  return typeof w === "number"
    ? Math.min(MAX_TABLE_COUNT, Math.floor(MAX_TABLE_ROLLS / w))
    : 0;
}

export function decideTableRoll(
  input: TableRollInput,
  world: {
    readonly files: TableFiles;
    /** The event log, which a draw reads for what is already drawn. */
    readonly events?: readonly EventLine[];
    /**
     * Where the roller stands, for who saw it: someone's roll is seen by its roller's perceivers
     * (world/perception.ts), as a plain roll is. Absent: no one is recorded.
     */
    readonly present?: {
      readonly roller: Entity;
      readonly entities: ReadonlyMap<string, Entity>;
      readonly calendar: CalendarDef | null;
      readonly party: readonly string[];
    };
  },
  ctx: CommitContext,
  rng: Rng,
): Plan<TableRollOutput> | Refusal {
  const t = tableOf(input.id, world.files, input.gm);
  if (isRefusal(t)) return t;
  if (
    !Number.isInteger(input.count) ||
    input.count < 1 ||
    input.count > MAX_TABLE_COUNT
  )
    return refuse("USAGE", "--count is between 1 and 20.");
  if (input.reason !== null && !validLine(input.reason, 200))
    return refuse("BAD_TEXT", badLine("--reason", input.reason, 200));
  const tables = readTables(world.files);
  if (!input.gm) {
    if (t.gm)
      return refuse(
        "TABLE_GM_ONLY",
        `That is ${GM_TABLE}: no player view may show what it gives.`,
        "Roll it with --gm, and never show that output to the player.",
      );
    const hidden = reachable(t, tables).find((x) => x.gm);
    if (hidden)
      return refuse(
        "TABLE_GM_ONLY",
        `The table ${t.id} names ${GM_TABLE}, so a player-visible roll could show a GM-only entry.`,
        `Roll it with --gm, or make ${t.id} name another table.`,
      );
  }
  if (input.reshuffle && !input.draw)
    return refuse("USAGE", "--reshuffle goes with --draw.");
  let deck: ReturnType<typeof deckOf> | undefined;
  if (input.draw) {
    if (t.dice.kind !== "weighted")
      return refuse(
        "USAGE",
        "--draw takes a table without dice: each entry is a card, its weight the copies.",
      );
    // the public deck's count is the party's to read, so no unseen draw may change it
    if (
      !input.gm &&
      input.who !== null &&
      !world.present?.party.includes(input.who)
    )
      return refuse(
        "USAGE",
        "Draw for someone outside the party with --gm: the public deck is the table's and the party's.",
      );
    deck = deckOf(t, world.events ?? [], input.gm, input.reshuffle === true);
    const cards = deck.left.reduce((s, n) => s + n, 0);
    if (input.count > cards)
      return refuse(
        "BAD_TABLE",
        `Only ${cards} left to draw from ${t.id}.`,
        "Draw fewer, or add --reshuffle to start the deck again.",
      );
  }
  const r = rollTable(rng, t.id, input.count, {
    ...(deck ? { deck } : {}),
    lookup: (id) => tables.get(id) ?? null,
    who: input.who,
    reason: input.reason,
    gm: input.gm,
    rollId: (n) => rollIdFor(ctx.seq, n),
  });
  if (!r.ok)
    return tableRollRefusal(
      t.id,
      input.count,
      r,
      reachedName(world.files, input.gm),
    );
  const warnings: Warning[] = [];
  if (input.reason === null)
    warnings.push({
      code: "ROLL_WITHOUT_REASON",
      message: "Give every roll a --reason, so history explains it.",
    });
  const why = input.reason ? ` (${input.reason})` : "";
  const results = r.picks.map((p) => p.text);
  return plan({
    command: "table",
    summary: `${input.gm ? "GM-only: " : ""}${input.who ?? "GM"} rolled on ${t.name} (${diceNotation(t)}): ${r.picks.map((p) => `${p.total}: ${p.text}`).join("; ")}${why}`,
    data: {
      action: "roll",
      table: t.id,
      count: input.count,
      who: input.who,
      reason: input.reason,
      results,
      ...(deck
        ? {
            draw: true,
            drawn: r.picks.map((p) => t.entries[p.entry]?.text ?? ""),
            ...(input.reshuffle ? { reshuffle: true } : {}),
          }
        : {}),
      ...(input.gm ? { gm: true } : {}),
      // someone's roll in front of the party is theirs to see, and to weigh for re-rolls; a --gm
      // one nobody saw
      ...(world.present
        ? {
            seen: input.gm
              ? []
              : presentAt(
                  world.present.roller,
                  world.present.entities,
                  world.present.calendar,
                  engineOf(ctx).clock,
                  world.present.party,
                ),
          }
        : {}),
    },
    rolls: r.rolls,
    output: {
      tableId: t.id,
      tableName: t.name,
      tableDice: diceNotation(t),
      gm: input.gm,
      who: input.who,
      reason: input.reason,
      tablePicks: r.picks.map(pickView),
      ...(deck ? { deckLeft: deck.left.reduce((s, n) => s + n, 0) } : {}),
    },
    warnings,
  });
}

/** How a view names a table a roll reaches: a party view never names a GM-only one. */
export const reachedName =
  (files: TableFiles, gm: boolean) =>
  (id: string): string => {
    const f = files.get(id);
    return !gm && f && isGmTableFile(f) ? GM_TABLE : `{table:${id}}`;
  };

/** Why a roll on `id` is refused: whatever the dice would show, as tableRollIssue found before the first die. */
export function tableRollRefusal(
  id: string,
  count: number,
  r: TableRollIssue,
  /** How the view names a table the roll reaches: a party view says GM_TABLE for a GM-only one. */
  named: (id: string) => string = (t) => `{table:${t}}`,
): Refusal {
  if (r.issue !== "TOO_MANY_ROLLS")
    return r.issue === "UNKNOWN_TABLE"
      ? refuse(
          "UNKNOWN_TABLE",
          `The table ${id} can reach ${named(r.table)}, which is not a table that reads.`,
          "Fix the entry, or add that table, then run bardo check.",
        )
      : refuse(
          "BAD_TABLE",
          `The tables ${id} names go more than ${MAX_TABLE_DEPTH} deep.`,
          "Fix the tables, then run bardo check.",
        );
  const most = Math.floor(MAX_TABLE_ROLLS / r.worst);
  return refuse(
    "BAD_TABLE",
    `One roll on ${id} can make up to ${r.worst} rolls, so ${count} could make ${r.worst * count}; at most ${MAX_TABLE_ROLLS}.`,
    most > 0
      ? `Roll it at most ${most} at once (--count ${most}).`
      : "Fix the tables, then run bardo check.",
  );
}
