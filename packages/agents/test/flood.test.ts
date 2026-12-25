import { describe, expect, it } from "vitest";
import { MAX_OUTPUT, run } from "../src/proc.ts";

describe("run", () => {
  it("stops an agent that prints past the cap", async () => {
    const script =
      'const chunk = "x".repeat(1 << 20); const go = () => process.stdout.write(chunk, go); go();';
    const r = await run(
      {
        cmd: process.execPath,
        args: ["-e", script],
        cwd: process.cwd(),
        env: { PATH: process.env.PATH ?? "" },
      },
      20_000,
    );
    expect(r.timedOut).toBe(false);
    expect(r.stdout.length).toBeLessThanOrEqual(MAX_OUTPUT);
    expect(r.stderr).toContain("size limit");
  }, 30_000);
});
