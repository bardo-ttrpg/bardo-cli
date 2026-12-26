// The agent can write the run folder: a link it leaves there must not steer the host's reads and writes.
import {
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
});
