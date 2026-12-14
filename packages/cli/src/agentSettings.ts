/**
 * The one rule `bardo init` gives each coding agent so that `bardo ...` commands run without a
 * permission prompt: a command prefix, nothing else. Each format is the agent's own, from its
 * documentation (docs/agents.md lists the links). OpenCode and Gemini's policy files are left
 * out: OpenCode asks for no shell command by default, and Gemini ignores project policy files.
 */
export interface SettingsFile {
  readonly path: string;
  /** What to do given what the file holds now (null: no file). */
  readonly make: (existing: string | null) => Change;
}

/** Text to write; "has": the rule is there already; "left": a file Bardo cannot merge into. */
export type Change = string | "has" | "left";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Adds `rule` to the string array at `keys` in a JSON settings file, keeping everything else. */
const mergeRule = (
  existing: string | null,
  keys: readonly [string, string],
  rule: string,
): Change => {
  const [outer, inner] = keys;
  if (existing === null || existing.trim() === "")
    return json({ [outer]: { [inner]: [rule] } });
  let parsed: unknown;
  try {
    parsed = JSON.parse(existing);
  } catch {
    return "left";
  }
  if (!isRecord(parsed)) return "left";
  const group = parsed[outer] ?? {};
  if (!isRecord(group)) return "left";
  const list = group[inner] ?? [];
  if (!Array.isArray(list) || list.some((x) => typeof x !== "string"))
    return "left";
  if (list.includes(rule)) return "has";
  return json({ ...parsed, [outer]: { ...group, [inner]: [...list, rule] } });
};

const CODEX_RULE = `prefix_rule(
    pattern = ["bardo"],
    decision = "allow",
    justification = "Bardo commands only: the campaign's dice, memory and secrets.",
    match = ["bardo roll 1d20"],
    not_match = ["rm -rf ."],
)
`;

export const SETTINGS_FILES: readonly SettingsFile[] = [
  {
    path: ".claude/settings.json",
    make: (e) => mergeRule(e, ["permissions", "allow"], "Bash(bardo *)"),
  },
  {
    path: ".codex/rules/bardo.rules",
    make: (e) => (e === null ? CODEX_RULE : "left"),
  },
  {
    path: ".gemini/settings.json",
    make: (e) => mergeRule(e, ["tools", "allowed"], "run_shell_command(bardo)"),
  },
];
