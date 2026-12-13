import { isNewId } from "../campaign/path.ts";
import { type Refusal, refuse } from "../errors.ts";
import { isMember } from "../guards.ts";
import { type Noop, type Plan, plan, validProse } from "../plan.ts";
import { ACTIVITY_ISSUE_TEXT, parseActivity } from "../rules/activity.ts";
import {
  ALL_BLOCKS,
  GROWTH_ISSUE_TEXT,
  type GrowthParse,
  headerOf,
  isDraftRule,
  parseAdvancement,
  parseCreation,
  ruleKindOf,
  STATUS_DRAFT,
} from "../rules/growth.ts";
import { MAX_RULE_FILE_BYTES } from "../rules/rule.ts";
import { parseSupplies, SUPPLIES_ISSUE_TEXT } from "../rules/supplies.ts";
import { CALENDAR_PATH, parseCalendar } from "../time/calendarFile.ts";
import type { CommitContext } from "../world.ts";

/** The rule files `rules put` writes: one per kind, each where its reader looks for it. */
export const PUT_KINDS = [
  "advancement",
  "creation",
  "activity",
  "supplies",
  "calendar",
] as const;
export type PutKind = (typeof PUT_KINDS)[number];

/** The id the calendar goes by in `rules approve`: the calendar has a file of its own, not a rules/<id>.md. */
export const CALENDAR_ID = "calendar";

/** The kinds of which a campaign keeps one (check errors on a second). */
const ONE_PER_CAMPAIGN: readonly string[] = ["advancement", "supplies"];

export const putPath = (kind: PutKind, id: string) =>
  kind === "calendar" ? CALENDAR_PATH : `rules/${id}.md`;

const growthParse = (
  kind: Exclude<PutKind, "calendar">,
  text: string,
): GrowthParse<{ readonly id: string }> =>
  kind === "advancement"
    ? parseAdvancement(text)
    : kind === "creation"
      ? parseCreation(text)
      : kind === "activity"
        ? parseActivity(text)
        : parseSupplies(text);

/** What `bardo check` says of a rule file of this kind that does not read. */
export const growthProblem = (
  kind: string,
  g: { readonly issue: string; readonly line?: number | undefined },
) =>
  `The ${kind} rule does not read: ${GROWTH_ISSUE_TEXT[g.issue] ?? SUPPLIES_ISSUE_TEXT[g.issue] ?? ACTIVITY_ISSUE_TEXT[g.issue] ?? g.issue} [${g.issue}]${g.line ? ` (line ${g.line})` : ""}`;

/** What `bardo check` says of a calendar that does not read, before its consequence. */
export const calendarProblem = (issues: readonly string[]) =>
  `The calendar does not read (${issues.join(", ")})`;

/** Why a file of this kind does not read as the rule bardo check reads, or null when it does. */
const readProblem = (kind: PutKind, text: string): string | null => {
  if (kind === "calendar") {
    const p = parseCalendar(text);
    return p.ok ? null : calendarProblem(p.issues);
  }
  const g = growthParse(kind, text);
  return g.ok ? null : growthProblem(kind, g);
};

/** Whether a file of this kind waits for the player's approval: its readers ignore it. */
export const isDraftFile = (kind: PutKind, text: string) => {
  if (kind !== "calendar")
    return ruleKindOf(text) === kind && isDraftRule(text);
  const lines = text.split(/\r?\n/);
  return lines[headOf(kind, lines).have]?.trim() === "status: draft";
};

const eol = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");

/** Where a file's head ends (a calendar's before its first section, a rule's at its closing ---) and where its status line is, or -1. */
const headOf = (kind: PutKind, lines: readonly string[]) => {
  const sections = lines.findIndex((l) => l.startsWith("## "));
  const end =
    kind === "calendar"
      ? sections < 0
        ? lines.length
        : sections
      : lines.indexOf("---", 1);
  return {
    end,
    have: lines.findIndex((l, i) => i < end && l.startsWith("status:")),
  };
};

const hasStatus = (kind: PutKind, text: string) =>
  headOf(kind, text.split(/\r?\n/)).have >= 0;

/** The file with its status line set to `status` (added when it has none). */
export function withStatus(
  kind: PutKind,
  text: string,
  status: "draft" | "approved",
): string {
  const lines = text.split(/\r?\n/);
  const line = `status: ${status}`;
  const { end, have } = headOf(kind, lines);
  if (have >= 0) lines[have] = line;
  else if (kind === "calendar")
    lines.splice(
      lines.findIndex((l) => /^<!-- bardo:calendar v\d+ -->$/.test(l.trim())) +
        1,
      0,
      line,
    );
  else lines.splice(end, 0, line);
  return lines.join(eol(text));
}

/** The id a put names: the one given, else the text's own `id:` line (the calendar's is fixed); null when it names none. */
export function putIdOf(
  kind: PutKind,
  given: string | null,
  text: string,
): string | null {
  if (kind === "calendar") return CALENDAR_ID;
  if (given !== null) return given;
  const h = headerOf(text, ALL_BLOCKS);
  return h.ok ? (h.header.values.get("id")?.value ?? null) : null;
}

export interface RulesPutInput {
  readonly kind: string;
  readonly id: string | null;
  readonly text: string;
}

/** What the campaign holds that a put must know: the file at its path, and the other files of its kind. */
export interface RulesPutWorld {
  readonly existing: string | null;
  /** The ids of the campaign's other files of this kind (for a kind a campaign keeps one of). */
  readonly others: readonly string[];
  /** The other file is a draft, which a put of its own id replaces. */
  readonly draftOthers?: boolean;
}

export interface RulesPutOutput {
  readonly kind: PutKind;
  readonly id: string;
  readonly status: "draft";
  readonly path: string;
}

export function decideRulesPut(
  input: RulesPutInput,
  world: RulesPutWorld,
  _ctx: CommitContext,
): Plan<RulesPutOutput> | Refusal {
  const { kind } = input;
  if (!isMember(PUT_KINDS, kind))
    return refuse(
      "USAGE",
      `The kind is one of ${PUT_KINDS.join(", ")} (got “${kind}”).`,
    );
  if (!validProse(input.text, MAX_RULE_FILE_BYTES))
    return refuse(
      "BAD_TEXT",
      "--text must be the rule's whole file: text of up to 64 KB, without control characters.",
    );
  let id: string;
  if (kind === "calendar") {
    if (input.id !== null)
      return refuse("USAGE", "The calendar takes no id: it is one file.");
    const p = parseCalendar(input.text);
    if (!p.ok) return refuse("BAD_RULE", `${calendarProblem(p.issues)}.`);
    id = CALENDAR_ID;
  } else {
    const g = growthParse(kind, input.text);
    if (!g.ok) return refuse("BAD_RULE", `${growthProblem(kind, g)}.`);
    id = input.id ?? g.rule.id;
    if (g.rule.id !== id)
      return refuse(
        "BAD_INPUT",
        `The rule's id: line is “${g.rule.id}”, not “${id}”: the file is rules/<id>.md.`,
      );
    if (!isNewId(id)) return refuse("BAD_ID");
    if (id === CALENDAR_ID)
      return refuse("BAD_ID", `“${CALENDAR_ID}” names the calendar.`);
    if (ONE_PER_CAMPAIGN.includes(kind) && world.others.some((o) => o !== id))
      return refuse(
        "RULE_EXISTS",
        `A campaign has one ${kind} rule, and rules/${world.others.find((o) => o !== id)}.md is one.`,
        world.draftOthers
          ? "That one is a draft: put it again under its own id to replace it, or take it back with bardo undo --gm."
          : "Ask the player to change or remove it by hand.",
      );
  }
  if (hasStatus(kind, input.text))
    return refuse(
      "BAD_RULE",
      "Leave out the status line: Bardo marks the rule as waiting for the player's approval.",
    );
  const path = putPath(kind, id);
  if (world.existing !== null && !isDraftFile(kind, world.existing))
    return refuse(
      "RULE_EXISTS",
      `The ${kind} rule ${id} already exists and is in use.`,
      "Ask the player to change or remove it by hand.",
    );
  return plan({
    command: "rules",
    summary: `Drafted the ${kind} rule ${id}`,
    data: { action: "put", rule: id, kind },
    changes: [{ path, content: withStatus(kind, input.text, STATUS_DRAFT) }],
    output: { kind, id, status: "draft", path },
  });
}

export interface RuleFileApproveOutput {
  readonly kind: PutKind;
  readonly id: string;
  readonly status: "approved";
  readonly path: string;
}

/** What `rules approve` does to a drafted rule file: lifts its draft mark. A file already in use is a no-op. */
export function decideRuleFileApprove(
  kind: PutKind,
  id: string,
  text: string,
  _ctx: CommitContext,
): Plan<RuleFileApproveOutput> | Noop<RuleFileApproveOutput> | Refusal {
  const path = putPath(kind, id);
  const output: RuleFileApproveOutput = { kind, id, status: "approved", path };
  if (!isDraftFile(kind, text)) return { noop: true, output };
  const problem = readProblem(kind, text);
  if (problem !== null)
    return refuse(
      "BAD_INPUT",
      `The ${kind} rule ${id} would not read back: ${problem}.`,
      "Fix the file, or put the rule again with bardo rules put (a draft is replaced), before approving.",
    );
  return plan({
    command: "rules",
    summary: `The player approved the ${kind} rule ${id}`,
    data: { action: "approve", rule: id, kind },
    changes: [{ path, content: withStatus(kind, text, "approved") }],
    output,
  });
}
