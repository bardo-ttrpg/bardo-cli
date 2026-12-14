/**
 * The one rule `bardo init` gives each coding agent so that `bardo ...` commands run without a
 * permission prompt: a command prefix, nothing else. Each format is the agent's own, from its
 * documentation (docs/agents.md lists the links). Codex and OpenCode get none: Codex runs a
 * rule's command outside its sandbox, and OpenCode asks for no shell command by default.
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

export const SETTINGS_FILES: readonly SettingsFile[] = [
  {
    path: ".claude/settings.json",
    make: (e) => mergeRule(e, ["permissions", "allow"], "Bash(bardo *)"),
  },
  {
    path: ".gemini/settings.json",
    make: (e) => mergeRule(e, ["tools", "allowed"], "run_shell_command(bardo)"),
  },
];

/** Why a settings file was kept, in a fixed phrase: never the raw error text. */
export const whyKept = (
  e: { readonly message: string },
  access: "read" | "write",
) =>
  /leads outside/.test(e.message)
    ? "it links outside the campaign folder"
    : /is larger than/.test(e.message)
      ? "it is too large"
      : /not a regular file/.test(e.message)
        ? "it is not a regular file"
        : `it could not be ${access === "read" ? "read" : "written"}`;

export const NOT_PLAIN_JSON =
  "it is not plain JSON that Bardo can add a rule to";
