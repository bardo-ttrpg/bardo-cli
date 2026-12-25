import { spawn } from "node:child_process";
import { once } from "node:events";
import { describe, expect, it } from "vitest";
import { MARKER, markedProcesses } from "../src/proc.ts";
import {
  classifyCommand,
  parseCodex,
  parseOpencode,
  printsToPlayer,
} from "../src/streams.ts";

const lines = (...e: unknown[]) => e.map((x) => JSON.stringify(x)).join("\n");

describe("low audit findings", () => {
  it.each([
    String.raw`/bin/bash -lc "bardo show \"The Mill\" --gm"`,
    String.raw`/bin/bash -lc "bardo note \"a\" --gm"`,
    String.raw`bardo show "a \"b" --gm "c d"`,
    String.raw`bardo show O\'Brien --gm --note 'x'`,
    String.raw`bardo note x\" --gm \"`,
  ])("an escaped quote does not hide --gm: %s", (command) => {
    expect(printsToPlayer(command)).toBe(false);
  });

  it("does not read a GM flag in quoted text", () => {
    expect(classifyCommand('bardo note add "never pass --gm to them"')).toBe(
      "player",
    );
    expect(classifyCommand("bash -lc 'bardo scene --gm'")).toBe("gm");
  });

  it("is incomplete when OpenCode's last step still called tools", () => {
    const step = (reason: string) => ({
      type: "step_finish",
      part: { reason },
    });
    expect(parseOpencode(lines(step("tool-calls"))).streamComplete).toBe(false);
    expect(
      parseOpencode(lines(step("tool-calls"), step("stop"))).streamComplete,
    ).toBe(true);
  });

  it("collects the Bardo output of Codex commands", () => {
    const run = (item: object) =>
      parseCodex(
        lines(
          {
            type: "item.completed",
            item: { id: "i1", type: "command_execution", ...item },
          },
          { type: "turn.completed" },
        ),
      );
    const done = run({
      command: "bash -lc 'bardo scene'",
      aggregated_output: "The mill.",
    });
    expect(done.bardoOutputs).toEqual(["The mill."]);
    expect(done.streamComplete).toBe(true);
    expect(run({ command: "bash -lc 'bardo scene'" }).streamComplete).toBe(
      false,
    );
  });

  it.runIf(process.platform === "linux")(
    "finds a process by a non-ASCII run marker",
    async () => {
      const value = "run-Cataño-ž";
      const child = spawn("sleep", ["30"], {
        env: { ...process.env, [MARKER]: value },
      });
      await once(child, "spawn");
      try {
        await expect.poll(() => markedProcesses(value)).toContain(child.pid);
      } finally {
        child.kill("SIGKILL");
      }
    },
  );
});
