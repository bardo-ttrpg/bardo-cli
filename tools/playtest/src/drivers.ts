// The agent drivers: each builds one turn's command line and reads the agent's JSON event
// stream back into the reply, the session id and any permission denials. Nothing here runs a
// process; run.ts does.
import { dirname, join } from "node:path";
import {
  type Invocation,
  MARKER,
  parseClaude,
  parseOpencode,
  type TurnOutput,
} from "@bardo/agents";
import type { Agent } from "./args.ts";

export {
  classifyCommand,
  jsonLines,
  parseClaude,
  parseOpencode,
  printsToPlayer,
  type TurnOutput,
} from "@bardo/agents";

export interface TurnContext {
  /** 1-based. */
  readonly turn: number;
  readonly line: string;
  /** Claude: the session id the harness chose; opencode: the id turn 1 reported. */
  readonly sessionId: string | null;
  /** The campaign folder: the agent's working directory. */
  readonly campaign: string;
  /** The folder holding the `bardo` shim. */
  readonly binDir: string;
  readonly model: string | null;
  /** Claude Code's reasoning effort; null: the model's default. */
  readonly effort: string | null;
  readonly env: Readonly<Record<string, string>>;
}

// The agent's environment is built from an allow list: a deny list missed
// credential headers (ANTHROPIC_CUSTOM_HEADERS), cloud credentials (AWS_*, GOOGLE_*) and
// provider switches (CLAUDE_CODE_USE_*). Subscription logins live in the agents' own state
// folders (~/.claude, ~/.local/share/opencode), not in the environment.
const ALLOWED = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "LANG",
  "TERM",
  "TZ",
  "TMPDIR",
]);
const ALLOWED_PREFIX = /^(LC_|XDG_)/;
/** Never passed, though allowed by prefix: the host's runtime folder, home of its control
 * sockets (re-review F1). The sandbox hides the folder as well. */
const DROPPED = new Set(["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"]);

/**
 * The agent's environment: the allowed variables of the harness's own, with the shim first on
 * PATH, the run marker, and the harness's switches (no self-update; OpenCode without the
 * ~/.claude instructions and skills).
 */
export function agentEnv(
  base: Readonly<Record<string, string | undefined>>,
  binDir: string,
  runDir: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(base))
    if (
      v !== undefined &&
      !DROPPED.has(k) &&
      (ALLOWED.has(k) || ALLOWED_PREFIX.test(k))
    )
      out[k] = v;
  out.PATH = `${binDir}:${base.PATH ?? "/usr/bin:/bin"}`;
  out[MARKER] = runDir;
  out.DISABLE_AUTOUPDATER = "1";
  out.OPENCODE_DISABLE_AUTOUPDATE = "1";
  out.OPENCODE_DISABLE_CLAUDE_CODE = "1";
  return out;
}

/**
 * Every instruction file above the campaign (CLAUDE.md, rules, AGENTS.md), which Claude Code
 * would otherwise load as well. The campaign's own stay loaded.
 */
export function claudeMdExcludes(campaign: string): string[] {
  const out: string[] = [];
  let d = dirname(campaign);
  for (;;) {
    for (const f of [
      "CLAUDE.md",
      "CLAUDE.local.md",
      ".claude/CLAUDE.md",
      ".claude/rules/**",
      "AGENTS.md",
      ".claude/AGENTS.md",
    ])
      out.push(join(d, f));
    const up = dirname(d);
    if (up === d) break;
    d = up;
  }
  return out;
}

export function claudeInvocation(c: TurnContext): Invocation {
  if (c.sessionId === null) throw new Error("claude needs a session id");
  return {
    cmd: "claude",
    args: [
      "-p",
      c.line,
      c.turn === 1 ? "--session-id" : "--resume",
      c.sessionId,
      "--model",
      c.model ?? "sonnet",
      "--output-format",
      "stream-json",
      "--verbose",
      // The project source is on so the campaign's CLAUDE.md, which imports the guide
      // (AGENTS.md), loads (issue #52: with none, the agent played without the guide); user and
      // local stay off. What the project source could load besides: the sandbox
      // seals the campaign's own .claude/ and .mcp.json (sealedPaths), and the --settings
      // guards below cover what a subfolder could add, a skill in <folder>/.claude/skills that
      // grants itself tools or runs hooks or shell. The subscription login is read from
      // ~/.claude regardless.
      "--setting-sources",
      "project",
      // The command line outranks project settings. Skill denied is a second layer:
      // --allowedTools never allows it either.
      "--settings",
      JSON.stringify({
        claudeMdExcludes: claudeMdExcludes(c.campaign),
        permissions: { deny: ["Skill"] },
        disableAllHooks: true,
        disableSkillShellExecution: true,
      }),
      ...(c.effort === null ? [] : ["--effort", c.effort]),
      // Variadic: it must come last.
      "--allowedTools",
      "Bash(bardo:*)",
      `Bash(${c.binDir}/bardo:*)`,
      "Read",
      "Edit",
      "Write",
      "Glob",
      "Grep",
    ],
    cwd: c.campaign,
    env: c.env,
  };
}

export function opencodeInvocation(c: TurnContext): Invocation {
  if (c.model === null) throw new Error("opencode needs a model");
  if (c.turn > 1 && c.sessionId === null)
    throw new Error("opencode needs the session id of turn 1");
  return {
    cmd: "opencode",
    args: [
      "run",
      "-m",
      c.model,
      "--format",
      "json",
      ...(c.turn > 1 ? ["-s", c.sessionId as string] : []),
      c.line,
    ],
    cwd: c.campaign,
    env: c.env,
  };
}

/**
 * The campaign's opencode.json: bardo and the file tools; no other shell command (a "read-only"
 * allow list let redirects, quoted find actions and `sort -o` write and run anything, since
 * OpenCode matches the raw command text). OpenCode checks each command against the bash patterns (*
 * is any text) and the last matching rule wins, so the catch-all deny comes first. The bubblewrap
 * sandbox is the boundary; this is the second layer.
 */
export function opencodeConfig(binDir: string) {
  const shim = join(binDir, "bardo");
  return {
    $schema: "https://opencode.ai/config.json",
    permission: {
      bash: {
        "*": "deny",
        bardo: "allow",
        "bardo *": "allow",
        [shim]: "allow",
        [`${shim} *`]: "allow",
      },
      read: "allow",
      edit: "allow",
      glob: "allow",
      grep: "allow",
      list: "allow",
      todowrite: "allow",
      webfetch: "deny",
      websearch: "deny",
      task: "deny",
      skill: "deny",
      lsp: "deny",
      question: "deny",
      external_directory: "deny",
      doom_loop: "deny",
    },
  };
}

export function invocation(agent: Agent, c: TurnContext): Invocation {
  switch (agent) {
    case "claude":
      return claudeInvocation(c);
    case "opencode":
      return opencodeInvocation(c);
    case "scripted":
      throw new Error("the scripted player runs bardo itself");
  }
}

export function parseOutput(agent: Agent, stdout: string): TurnOutput {
  switch (agent) {
    case "claude":
      return parseClaude(stdout);
    case "opencode":
      return parseOpencode(stdout);
    case "scripted":
      throw new Error("the scripted player has no event stream");
  }
}
