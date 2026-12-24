import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";
import { executable } from "../src/proc.ts";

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
