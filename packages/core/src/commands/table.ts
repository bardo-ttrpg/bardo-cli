import {
  conditionCount,
  type EncounterConditions,
  serializeConditions,
} from "../encounters/conditions.ts";
import { isRefusal, type Refusal, refuse } from "../errors.ts";
import { type Plan, plan, validLine, validProse } from "../plan.ts";
import {
  countLimitedWarning,
  isGmTableFile,
  MAX_TABLE_COUNT,
  reachedName,
  readTables,
  type TableFiles,
  tableCountLimit,
  tableOf,
} from "../tables/rolling.ts";
import { STARTER_NAMES, starterTableText } from "../tables/starter.ts";
import {
  crossTableIssues,
  diceNotation,
  entryKey,
  GM_TABLE,
  isTableId,
  MAX_TABLE_ROLLS,
  parseTableFile,
  playerBody,
  type Table,
  tableIssueText,
  tablePath,
} from "../tables/table.ts";
import type { CommitContext } from "../world.ts";

export interface TableAddInput {
  readonly id: string;
  readonly name: string | null;
  readonly entries: readonly string[];
  readonly dice: string | null;
  readonly gm: boolean;
  readonly text: string | null;
  /** `starter:<name>`: copy one of Bardo's starter tables. */
  readonly from: string | null;
  /** An encounter table's conditions (bardo encounter add); absent for a plain table. */
  readonly encounter?: EncounterConditions;
}

export interface TableAddOutput {
  readonly tableId: string;
  /** A GM-only table's output is the GM view, so it names the table too. */
  readonly tableName: string;
  readonly tableDice: string;
  readonly gm: boolean;
  readonly entryCount: number;
  readonly path: string;
  readonly starterFrom: string | null;
  /** An encounter table: it fits where and when its conditions say (absent for a plain table). */
  readonly encounter?: true;
}

export function decideTableAdd(
  input: TableAddInput,
  world: { readonly exists: boolean; readonly files: TableFiles },
  _ctx: CommitContext,
): Plan<TableAddOutput> | Refusal {
  if (!isTableId(input.id)) return refuse("BAD_ID");
  if (world.exists) {
    const theirs = world.files.get(input.id);
    return !input.gm && theirs && isGmTableFile(theirs)
      ? refuse(
          "TABLE_EXISTS",
          `That id belongs to ${GM_TABLE}.`,
          "Pick another id, or add --gm to work on it as the GM.",
        )
      : refuse(
          "TABLE_EXISTS",
          `tables/${input.id}.md already exists.`,
          "Show it with bardo table show, edit the file and run bardo check --accept, or pick another id.",
        );
  }
  let content: string;
  let starter: string | null = null;
  if (input.from !== null) {
    const m = /^starter:(.+)$/.exec(input.from);
    const name = m?.[1] ?? "";
    if (!m || !STARTER_NAMES.includes(name))
      return refuse(
        "USAGE",
        `--from names a starter table: starter:${STARTER_NAMES.join(", starter:")}.`,
      );
    if (
      input.entries.length ||
      input.dice !== null ||
      input.name !== null ||
      input.text !== null ||
      input.gm ||
      (input.encounter !== undefined &&
        conditionCount(input.encounter) +
          (input.encounter.chance === null ? 0 : 1) >
          0)
    )
      return refuse(
        "USAGE",
        "--from copies a starter table as it is: leave out --name, --entry, --dice, --text, --gm and the conditions, then edit the copy and run bardo check --accept.",
      );
    content = starterTableText(name, input.id) ?? "";
    starter = name;
  } else {
    if (input.name === null || !validLine(input.name, 200))
      return refuse(
        "USAGE",
        "--name is the table's name, one line of up to 200 characters.",
      );
    if (input.entries.length === 0)
      return refuse(
        "USAGE",
        'Give the entries with --entry "<text>" (repeatable): "3-5: <text>" with --dice, or "<weight>: <text>" or just "<text>" without.',
      );
    for (const e of input.entries)
      if (!validLine(e, 320))
        return refuse(
          "BAD_TEXT",
          "Each --entry is one line of up to 300 characters.",
        );
    if (input.text !== null && !validProse(input.text))
      return refuse(
        "BAD_TEXT",
        "--text must be prose of up to 8,000 characters.",
      );
    content = serializeTableInput(input);
  }
  const parsed = parseTableFile(content);
  if (!parsed.ok)
    return refuse(
      "BAD_TABLE",
      `The table does not read: ${tableIssueText(parsed.issue)}.`,
      "Fix the entries or the dice and run the command again.",
    );
  const t = parsed.table;
  const tables = readTables(world.files);
  const key = (i: readonly string[]) => i.join("\u0000");
  const before = new Set(crossTableIssues(tables).map(key));
  tables.set(t.id, t);
  const after = crossTableIssues(tables);
  const own = after.find(([id]) => id === t.id);
  if (own) {
    const named = world.files.get(own[2]);
    return refuse(
      "BAD_TABLE",
      crossIssueText(
        own[1],
        own[2],
        input.gm,
        named !== undefined && isGmTableFile(named),
      ),
      "Fix the entries and run the command again.",
    );
  }
  // A table another one names can push that one past a cap it kept before.
  const caused = after.find(
    (i) => i[1] === "TABLE_TOO_MANY_ROLLS" && !before.has(key(i)),
  );
  if (caused)
    return refuse(
      "BAD_TABLE",
      `With it, ${!input.gm && tables.get(caused[0])?.gm ? GM_TABLE : caused[0]} could make up to ${caused[2]} rolls in one roll; at most ${MAX_TABLE_ROLLS}.`,
      "Fix the entries and run the command again.",
    );
  const limit = tableCountLimit(t, tables);
  return plan({
    warnings: limit < MAX_TABLE_COUNT ? [countLimitedWarning(t.id, limit)] : [],
    command: "table",
    summary: `Added the table ${t.id}${t.gm ? " (GM only)" : ""}${starter ? ` from the starter ${starter}` : ""}`,
    data: {
      action: "add",
      table: t.id,
      ...(starter ? { from: starter } : {}),
      ...(t.gm ? { gm: true } : {}),
      ...(t.encounter ? { encounter: true } : {}),
    },
    changes: [{ path: tablePath(t.id), content }],
    output: {
      tableId: t.id,
      tableName: t.name,
      tableDice: diceNotation(t),
      gm: t.gm,
      entryCount: t.entries.length,
      path: tablePath(t.id),
      starterFrom: starter,
      ...(t.encounter ? { encounter: true as const } : {}),
    },
  });
}

const serializeTableInput = (input: TableAddInput) =>
  [
    "---",
    "bardo: table",
    `id: ${input.id}`,
    `name: ${JSON.stringify(input.name)}`,
    ...(input.dice === null ? [] : [`dice: ${input.dice}`]),
    ...(input.gm ? ["gm: true"] : []),
    ...(input.encounter ? serializeConditions(input.encounter) : []),
    "---",
    "",
    `# ${(input.name ?? input.id).replace(/^#+/, "")}`,
    "",
    ...(input.text === null ? [] : [input.text.trim(), ""]),
    ...input.entries.map((e) => `- ${e.trim()}`),
    "",
  ].join("\n");

/**
 * What a cross-table issue means; only the GM's view (`gm`) names the GM-only table a player table
 * names. `hidden`: the table it names is GM-only, or so is the table with the issue, so a party
 * view does not name it.
 */
export const crossIssueText = (
  issue: string,
  detail: string,
  gm: boolean,
  hidden = false,
) =>
  issue === "UNKNOWN_TABLE"
    ? hidden && !gm
      ? "It names a table that does not read."
      : `It names {table:${detail}}, which is not a table that reads.`
    : issue === "GM_TABLE_REF"
      ? `It names ${gm ? `the GM-only table ${detail}` : GM_TABLE}, so a player-visible roll would show a GM-only entry. Make this table GM-only too (gm: true), or name another table.`
      : issue === "TABLE_CYCLE"
        ? "Its tables name each other in a loop, so a roll would never end."
        : issue === "TABLE_TOO_MANY_ROLLS"
          ? `One roll on it can make up to ${detail} rolls, its inline dice and the tables it names included; at most ${MAX_TABLE_ROLLS}.`
          : `Its tables name each other ${detail} deep; at most 4.`;

export interface TableSummary {
  readonly tableId: string;
  readonly tableName: string;
  readonly tableDice: string;
  readonly gm: boolean;
  readonly entryCount: number;
}

const summaryOf = (t: Table): TableSummary => ({
  tableId: t.id,
  tableName: t.name,
  tableDice: diceNotation(t),
  gm: t.gm,
  entryCount: t.entries.length,
});

/** The tables a view may list: GM-only ones for the GM alone; files that do not read, by path. */
export function tableList(
  files: TableFiles,
  gm: boolean,
): {
  readonly tableList: readonly TableSummary[];
  readonly unreadable: readonly string[];
  readonly starterNames: readonly string[];
} {
  const tables = [...readTables(files).values()].filter((t) => gm || !t.gm);
  return {
    tableList: tables.map(summaryOf),
    unreadable: [...files.entries()]
      .filter(
        ([id, f]) =>
          (!f.parse.ok || f.parse.table.id !== id) && (gm || !isGmTableFile(f)),
      )
      .map(([id]) => tablePath(id)),
    starterNames: STARTER_NAMES,
  };
}

export interface TableShow extends TableSummary {
  readonly tableText: string;
  readonly tableEntries: readonly {
    readonly entryKey: string;
    readonly entryText: string;
  }[];
}

/** One table as a view may see it: a GM-only table is the GM's alone, GM-only notes too. */
export function tableShow(
  id: string,
  files: TableFiles,
  gm: boolean,
): TableShow | Refusal {
  const t = tableOf(id, files, gm);
  if (isRefusal(t)) return t;
  if (t.gm && !gm)
    return refuse(
      "TABLE_GM_ONLY",
      `That is ${GM_TABLE}.`,
      "Add --gm to show it, and never show that output to the player.",
    );
  // a player table may name a GM-only one, whose id a player view does not say
  const reached = reachedName(files, gm);
  const veiledIds = (text: string) =>
    text.replace(/\{table:([^}]*)\}/g, (_, to: string) => reached(to));
  return {
    ...summaryOf(t),
    tableText: gm ? t.body.trim() : veiledIds(playerBody(t)),
    tableEntries: t.entries.map((e) => ({
      entryKey: entryKey(t, e),
      entryText: veiledIds(e.text),
    })),
  };
}
