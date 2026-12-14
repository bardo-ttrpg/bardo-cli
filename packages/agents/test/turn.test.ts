import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  claudeMdExcludes,
  type PlayTurn,
  parseCodex,
  playInvocation,
} from "../src/index.ts";

const turn = (over: Partial<PlayTurn> = {}): PlayTurn => ({
  agent: "claude",
  line: "I open the door.",
  sessionId: null,
  model: null,
  cwd: "/camp",
  env: { PATH: "/bin", GONE: undefined },
  timeoutMs: 1000,
  ...over,
});

describe("playInvocation", () => {
  it("starts a Claude Code session on turn 1 and resumes it after", () => {
    const first = playInvocation(
      turn(),
      "11111111-1111-4111-8111-111111111111",
    );
    expect(first.cmd).toBe("claude");
    expect(first.args.slice(0, 4)).toEqual([
      "-p",
      "I open the door.",
      "--session-id",
      "11111111-1111-4111-8111-111111111111",
    ]);
    expect(first.args).toContain("stream-json");
    // no AGENTS.md in /camp: nothing to append
    expect(first.args.slice(first.args.indexOf("--setting-sources"))).toEqual([
      "--setting-sources",
      "user",
      "--settings",
      JSON.stringify({
        claudeMdExcludes: claudeMdExcludes("/camp"),
        disableAllHooks: true,
        disableSkillShellExecution: true,
      }),
      "--strict-mcp-config",
      "--allowedTools",
      "Bash(bardo:*)",
      "Skill(bardo-gm)",
      "Skill(bardo:bardo-gm)",
      "Read(./**)",
      "Edit(./**)",
    ]);
    expect(first.args).not.toContain("--model");
    expect(first.cwd).toBe("/camp");
    expect(first.env).toEqual({ PATH: "/bin" });
    const next = playInvocation(turn({ sessionId: "abc", model: "sonnet" }));
    expect(next.args.slice(2, 4)).toEqual(["--resume", "abc"]);
    expect(next.args[next.args.indexOf("--model") + 1]).toBe("sonnet");
  });

  it("runs OpenCode with its json format and -s on later turns", () => {
    const a = playInvocation(turn({ agent: "opencode", model: "strata/q" }));
    expect(a.cmd).toBe("opencode");
    expect(a.env.OPENCODE_DISABLE_CLAUDE_CODE).toBe("1");
    expect(a.args).toEqual([
      "run",
      "--format",
      "json",
      "-m",
      "strata/q",
      "I open the door.",
    ]);
    const b = playInvocation(turn({ agent: "opencode", sessionId: "ses_1" }));
    expect(b.args).toEqual([
      "run",
      "--format",
      "json",
      "-s",
      "ses_1",
      "I open the door.",
    ]);
  });

  it("runs Codex with exec, and exec resume <id> on later turns", () => {
    const a = playInvocation(turn({ agent: "codex", model: "gpt-x" }));
    expect(a.args.slice(0, 2)).toEqual(["exec", "--json"]);
    expect(a.args).toContain("gpt-x");
    const b = playInvocation(turn({ agent: "codex", sessionId: "th_1" }));
    expect(b.args.slice(0, 3)).toEqual(["exec", "resume", "th_1"]);
  });

  it("never lets a line that starts with a dash read as a flag", () => {
    for (const agent of ["claude", "opencode", "codex"] as const) {
      const inv = playInvocation(turn({ agent, line: "--help me" }));
      expect(inv.args).not.toContain("--help me");
      expect(inv.args).toContain(" --help me");
    }
  });
});

describe("playInvocation with a campaign guide", () => {
  it("appends the campaign's AGENTS.md, as the project CLAUDE.md is not loaded", () => {
    const dir = mkdtempSync(join(tmpdir(), "bardo-agents-"));
    try {
      writeFileSync(join(dir, "AGENTS.md"), "# Guide\n");
      const inv = playInvocation(turn({ cwd: dir }));
      const at = inv.args.indexOf("--append-system-prompt-file");
      expect(inv.args.slice(at, at + 2)).toEqual([
        "--append-system-prompt-file",
        "AGENTS.md",
      ]);
      expect(inv.args.indexOf("--setting-sources")).toBeLessThan(at);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("parseCodex", () => {
  const stream = (...events: object[]) =>
    events.map((e) => JSON.stringify(e)).join("\n");

  it("reads the thread id and the last agent message", () => {
    const out = parseCodex(
      stream(
        { type: "thread.started", thread_id: "th_9" },
        {
          type: "item.completed",
          item: { type: "agent_message", text: "One." },
        },
        { type: "item.completed", item: { type: "command_execution" } },
        {
          type: "item.completed",
          item: { type: "agent_message", text: "Two." },
        },
        { type: "turn.completed" },
      ),
    );
    expect(out).toMatchObject({
      sessionId: "th_9",
      texts: ["One.", "Two."],
      final: "Two.",
      error: null,
      streamComplete: true,
    });
  });

  it("reports a failed turn and a stream that stopped early", () => {
    expect(
      parseCodex(
        stream({ type: "turn.failed", error: { message: "no quota" } }),
      ).error,
    ).toBe("no quota");
    expect(
      parseCodex(stream({ type: "thread.started", thread_id: "t" })).error,
    ).toBe("no turn.completed event");
  });
});
