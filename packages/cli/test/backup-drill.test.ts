// The restore drill of docs/campaigns.md: a copy of the whole folder brings a damaged campaign back.
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample, tempDir } from "./helpers.ts";

describe("a full backup", () => {
  it("restores a campaign whose history and state were destroyed", async () => {
    const dir = copyExample();
    const backup = tempDir();
    try {
      const read = async () => [
        (await bardoIn(dir, "history", "--gm", "-n", "1000")).stdout,
        (await bardoIn(dir, "scene")).stdout,
      ];
      const before = await read();
      cpSync(dir, backup, { recursive: true });

      rmSync(join(dir, ".bardo/state.json"));
      writeFileSync(join(dir, ".bardo/events.jsonl"), "damaged\n");
      expect((await bardoIn(dir, "check")).code).not.toBe(0);

      rmSync(dir, { recursive: true, force: true });
      cpSync(backup, dir, { recursive: true });
      expect((await bardoIn(dir, "check")).code).toBe(0);
      expect(await read()).toEqual(before);
    } finally {
      cleanup(dir);
      cleanup(backup);
    }
  });
});
