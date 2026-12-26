// The agent can write the run folder: a link it leaves there must not steer the host's reads and writes.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dropLinks } from "../src/run.ts";

describe.skipIf(process.platform === "win32")("dropLinks", () => {
  it("removes every link under the folder, following none", () => {
    const root = mkdtempSync(join(tmpdir(), "bardo-links-"));
    try {
      const host = join(root, "host");
      const dir = join(root, "run");
      mkdirSync(host);
      mkdirSync(join(dir, "out"), { recursive: true });
      writeFileSync(join(host, "secret.md"), "kept");
      writeFileSync(join(dir, "out/real.txt"), "stays");
      symlinkSync(join(host, "secret.md"), join(dir, "out/turn-02.txt"));
      symlinkSync(host, join(dir, "campaign"));
      dropLinks(dir);
      expect(existsSync(join(dir, "out/turn-02.txt"))).toBe(false);
      expect(existsSync(join(dir, "campaign"))).toBe(false);
      expect(readFileSync(join(host, "secret.md"), "utf8")).toBe("kept");
      expect(readFileSync(join(dir, "out/real.txt"), "utf8")).toBe("stays");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("opens folders and files the agent locked, so the run still gets its result", () => {
    const dir = mkdtempSync(join(tmpdir(), "bardo-links-"));
    const locked = join(dir, "locked");
    try {
      mkdirSync(locked);
      writeFileSync(join(locked, "note.txt"), "read me");
      symlinkSync("/etc/hostname", join(locked, "link"));
      chmodSync(join(locked, "note.txt"), 0);
      chmodSync(locked, 0);
      dropLinks(dir);
      expect(existsSync(join(locked, "link"))).toBe(false);
      expect(readFileSync(join(locked, "note.txt"), "utf8")).toBe("read me");
    } finally {
      chmodSync(locked, 0o700);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
