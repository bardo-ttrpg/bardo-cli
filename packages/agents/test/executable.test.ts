import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";
import { executable, run } from "../src/proc.ts";

describe("run", () => {
  it("rejects when its log files cannot be written", async () => {
    const missing = join(tmpdir(), "bardo-no-such-folder", "log");
    await expect(
      run(
        {
          cmd: process.execPath,
          args: ["-e", ""],
          cwd: tmpdir(),
          env: {},
        },
        10_000,
        { stdout: missing, stderr: missing },
      ),
    ).rejects.toThrow(/ENOENT/);
  });
});

describe("executable on Windows", () => {
  it("is the .exe in an absolute PATH folder, never one of the working folder", () => {
    const dir = mkdtempSync(join(tmpdir(), "bardo-exe-"));
    try {
      writeFileSync(join(dir, "claude.exe"), "");
      chmodSync(join(dir, "claude.exe"), 0o755);
      expect(executable("claude", `.${delimiter}${dir}`, "win32")).toBe(
        join(dir, "claude.exe"),
      );
      expect(executable("claude", ".", "win32")).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
