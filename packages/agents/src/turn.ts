// One turn of a conversation with a coding agent run through its non-interactive mode: the
// command line, the process, and the reply read back out of the agent's event stream.
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { type Invocation, MARKER, run } from "./proc.ts";
import {
  parseClaude,
  parseCodex,
  parseOpencode,
  type TurnOutput,
} from "./streams.ts";

export const PLAY_AGENTS = ["opencode", "claude", "codex"] as const;
export type PlayAgent = (typeof PLAY_AGENTS)[number];

export interface PlayTurn {
  readonly agent: PlayAgent;
  readonly line: string;
  /** The agent's session from an earlier turn; null on the first. */
  readonly sessionId: string | null;
  readonly model: string | null;
  /** The campaign folder: the agent's working directory. */
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs: number;
  /**
   * A file holding the campaign's guide, for Claude Code, which does not load the campaign's
   * CLAUDE.md here. The caller checks and owns it.
   */
  readonly guideFile?: string | null;
}

export type TurnResult =
  | {
      readonly ok: true;
      readonly sessionId: string | null;
      /** The agent's final message: the one the player is shown. */
      readonly text: string;
    }
  | {
      readonly ok: false;
      readonly sessionId: string | null;
      readonly why: "missing" | "timeout" | "exit" | "empty";
    };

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

/** What a later agent session in the campaign would load or run; AGENTS.md stays, for the GM's notes. */
const AGENT_CONFIG = [
  ".claude/**",
  ".codex/**",
  ".opencode/**",
  ".gemini/**",
  ".agents/**",
  ".git/**",
  ".mcp.json",
  "CLAUDE.md",
  "CLAUDE.local.md",
  "AGENTS.override.md",
  "GEMINI.md",
  "opencode.json",
  "opencode.jsonc",
];

/** A value that starts with `-` would read as a flag where the agent takes the message. */
const asMessage = (line: string) => (line.startsWith("-") ? ` ${line}` : line);

/** The command line of one turn. Claude's session is chosen here (a uuid) on the first turn. */
export function playInvocation(
  t: PlayTurn,
  claudeSession: string = randomUUID(),
): Invocation {
  const env = Object.fromEntries(
    Object.entries(t.env).filter(
      (e): e is [string, string] => e[1] !== undefined,
    ),
  );
  const model = t.model === null ? [] : ["--model", t.model];
  switch (t.agent) {
    case "claude":
      return {
        cmd: "claude",
        args: [
          "-p",
          asMessage(t.line),
          t.sessionId === null ? "--session-id" : "--resume",
          t.sessionId ?? claudeSession,
          "--output-format",
          "stream-json",
          "--verbose",
          ...model,
          // A campaign someone else made can ship settings (permission rules), skills, hooks
          // and MCP servers. Only the user's own settings load, so the campaign's project and
          // local settings and skills do not; that also leaves out its CLAUDE.md, so the guide
          // (AGENTS.md) is appended to the system prompt instead. The command line outranks
          // the user's settings for the rest.
          "--setting-sources",
          "user",
          ...(t.guideFile == null
            ? []
            : ["--append-system-prompt-file", t.guideFile]),
          "--settings",
          JSON.stringify({
            claudeMdExcludes: claudeMdExcludes(t.cwd),
            // deny outranks the allow below and the user's own permission mode
            permissions: {
              deny: AGENT_CONFIG.map((p) => `Edit(**/${p})`),
            },
            disableAllHooks: true,
            disableSkillShellExecution: true,
          }),
          "--strict-mcp-config",
          // Variadic: it must come last. Claude's own permission prompts cannot be answered in
          // this mode, so the tools a Game Master needs are allowed up front.
          "--allowedTools",
          "Bash(bardo:*)",
          // The bardo-gm skill, a user's own plugin; its shell commands are off above.
          "Skill(bardo-gm)",
          "Skill(bardo:bardo-gm)",
          // A Read rule also governs Glob and Grep, and an Edit rule also governs Write: rules
          // written for those tools match nothing. The paths are relative to the working
          // directory, which is the campaign folder.
          "Read(./**)",
          "Edit(./**)",
        ],
        cwd: t.cwd,
        env,
      };
    case "opencode":
      return {
        cmd: "opencode",
        args: [
          "run",
          "--format",
          "json",
          ...(t.model === null ? [] : ["-m", t.model]),
          ...(t.sessionId === null ? [] : ["-s", t.sessionId]),
          asMessage(t.line),
        ],
        cwd: t.cwd,
        env: { ...env, OPENCODE_DISABLE_CLAUDE_CODE: "1" },
      };
    case "codex":
      return {
        cmd: "codex",
        args: [
          "exec",
          ...(t.sessionId === null ? [] : ["resume", t.sessionId]),
          "--json",
          "--skip-git-repo-check",
          "-c",
          'sandbox_mode="workspace-write"',
          ...model,
          asMessage(t.line),
        ],
        cwd: t.cwd,
        env,
      };
  }
}

const parsers: Record<PlayAgent, (stdout: string) => TurnOutput> = {
  claude: parseClaude,
  opencode: parseOpencode,
  codex: parseCodex,
};

/**
 * Runs one turn and waits for the whole of it: the reply is read from the finished stream, so
 * nothing the agent wrote is shown while it is still being written. A failure says only which
 * kind it was, never anything the agent printed.
 */
export async function playTurn(t: PlayTurn): Promise<TurnResult> {
  const claudeSession = randomUUID();
  const inv = playInvocation(t, claudeSession);
  const finished = await run(
    { ...inv, env: { ...inv.env, [MARKER]: `play-${claudeSession}` } },
    t.timeoutMs,
  );
  const out = parsers[t.agent](finished.stdout);
  const sessionId = out.sessionId ?? t.sessionId;
  const fail = (why: "missing" | "timeout" | "exit" | "empty"): TurnResult => ({
    ok: false,
    sessionId,
    why,
  });
  if (finished.timedOut) return fail("timeout");
  if (finished.code === null && finished.signal === null && out.final === "")
    return fail("missing");
  if (finished.code !== 0 || out.error !== null) return fail("exit");
  if (out.final.trim() === "") return fail("empty");
  return { ok: true, sessionId, text: out.final };
}
