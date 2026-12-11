import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildProblem, buildsFor, problemsFor } from "./build-fresh.ts";

const dirs: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), "bardo-fresh-"));
  dirs.push(dir);
  mkdirSync(join(dir, "src"));
  return dir;
};
const stamp = (file: string, seconds: number) => {
  writeFileSync(file, "x");
  utimesSync(file, seconds, seconds);
};
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("the build freshness check", () => {
  it("names pnpm build when the build is missing", () => {
    const dir = scratch();
    expect(buildProblem(join(dir, "out.mjs"), [join(dir, "src")])).toContain(
      "pnpm build",
    );
  });

  it("names pnpm build when a source is newer than the build", () => {
    const dir = scratch();
    stamp(join(dir, "out.mjs"), 1000);
    mkdirSync(join(dir, "src/deep"));
    stamp(join(dir, "src/deep/a.ts"), 2000);
    expect(buildProblem(join(dir, "out.mjs"), [join(dir, "src")])).toContain(
      "pnpm build",
    );
  });

  it("passes a build newer than every source, and sources that do not exist", () => {
    const dir = scratch();
    stamp(join(dir, "src/a.ts"), 1000);
    stamp(join(dir, "out.mjs"), 2000);
    expect(
      buildProblem(join(dir, "out.mjs"), [join(dir, "src"), join(dir, "none")]),
    ).toBeUndefined();
  });

  it("asks for no build for a core test, and the test and published bundles for a cli test", () => {
    expect(buildsFor("/r/packages/core/test/a.test.ts")).toEqual([]);
    expect(problemsFor(["/r/packages/core/test/a.test.ts"])).toEqual([]);
    expect(buildsFor("/r/packages/cli/test/a.test.ts")).toHaveLength(2);
    expect(buildsFor("/r/packages/mcp/test/a.test.ts")).toHaveLength(2);
    expect(buildsFor("/r/tools/playtest/test/a.test.ts")).toHaveLength(1);
  });
});
