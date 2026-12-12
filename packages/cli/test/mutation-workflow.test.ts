import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FLOORS, scoreOf, verdict } from "../scripts/mutation-floor.ts";
import { mutationOverrides } from "../scripts/mutation-tests.ts";

const root = (p: string) =>
  fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const read = (p: string) =>
  readFileSync(root(p), "utf8").replace(/\r\n/g, "\n");
const WORKFLOW = read(".github/workflows/mutation.yml");
const STRYKER: { mutate: string[]; vitest: { configFile: string } } =
  JSON.parse(read("stryker.config.json"));
const TESTS: Record<string, string[]> = JSON.parse(
  read("packages/cli/scripts/mutation-tests.json"),
);

/** Every src file that calls `file`, itself included: those that import it, and so on up. */
const callers = (file: string) => {
  const srcDir = root("packages/cli/src");
  const graph = readdirSync(srcDir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts"))
    .map((f) => {
      const imports = [
        ...read(`packages/cli/src/${f}`).matchAll(
          /from "(\.[^"]+)"|import\("(\.[^"]+)"\)/g,
        ),
      ].map((m) =>
        join("packages/cli/src", dirname(f), m[1] ?? m[2] ?? "").replace(
          /\.js$/,
          ".ts",
        ),
      );
      return [join("packages/cli/src", f), imports] as const;
    });
  const found = new Set([file]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [f, imports] of graph)
      if (!found.has(f) && imports.some((i) => found.has(i))) {
        found.add(f);
        grew = true;
      }
  }
  return found;
};

/** Tests that name a module that calls `file` in an import, and so run it in this process. */
const importers = (file: string) => {
  const modules = [...callers(file)].map((f) =>
    f.replace("packages/cli/", "../").replace(/\.ts$/, ""),
  );
  return readdirSync(root("packages/cli/test"))
    .filter((t) => t.endsWith(".test.ts"))
    .filter((t) => {
      const text = read(`packages/cli/test/${t}`);
      return modules.some((m) => text.includes(`from "${m}.ts"`));
    })
    .map((t) => `packages/cli/test/${t}`);
};

/** In-process importers a list leaves out, and why: they only spawn the built bin otherwise. */
const BIN_ONLY: Record<string, string[]> = {
  "packages/cli/src/store.ts": ["packages/cli/test/process.test.ts"],
  "packages/cli/src/journal.ts": ["packages/cli/test/process.test.ts"],
  "packages/cli/src/guideSync.ts": ["packages/cli/test/process.test.ts"],
  "packages/cli/src/recovery.ts": ["packages/cli/test/process.test.ts"],
};

const report = (statuses: string[]) => ({
  files: { "a.ts": { mutants: statuses.map((status) => ({ status })) } },
});

describe("the mutation workflow", () => {
  it("runs on a schedule and by hand, never on a pull request or push", () => {
    expect(WORKFLOW).toMatch(/\n {2}schedule:\n/);
    expect(WORKFLOW).toMatch(/\n {2}workflow_dispatch:\n/);
    expect(WORKFLOW).not.toMatch(/pull_request|^ {2}push:/m);
  });

  it("reads the repository and nothing else, with every action pinned to a SHA", () => {
    expect(WORKFLOW).toMatch(/permissions:\n {2}contents: read\n/);
    expect(WORKFLOW.match(/permissions:/g)).toHaveLength(1);
    expect(WORKFLOW).toMatch(/persist-credentials: false/);
    const uses = [...WORKFLOW.matchAll(/uses: [\w./-]+@(\S+)/g)];
    expect(uses.length).toBeGreaterThan(0);
    for (const [, ref] of uses) expect(ref).toMatch(/^[0-9a-f]{40}$/);
  });

  it("runs Stryker on one file a job with the lessons of #60, then the floor", () => {
    expect(WORKFLOW).toMatch(
      /stryker run --mutate \$\{\{ matrix\.file \}\} --ignoreStatic --dryRunTimeoutMinutes 30 --concurrency 3 /,
    );
    expect(WORKFLOW).toContain("fail-fast: false");
    expect(WORKFLOW).toMatch(
      /env:\n {10}BARDO_MUTATION_FILE: \$\{\{ matrix\.file \}\}\n {8}run: pnpm exec stryker/,
    );
    expect(WORKFLOW).toMatch(/mutation-floor\.ts \$\{\{ matrix\.file \}\}/);
    expect(WORKFLOW).not.toMatch(/\|\| *true|continue-on-error/);
  });

  it("never cancels a run, keeps the report and gives Stryker less time than the job", () => {
    expect(WORKFLOW).toMatch(
      /concurrency:\n {2}group: mutation\n {2}cancel-in-progress: false\n/,
    );
    const job = Number(WORKFLOW.match(/\n {4}timeout-minutes: (\d+)/)?.[1]);
    const stryker = Number(
      WORKFLOW.match(/name: Stryker\n {8}timeout-minutes: (\d+)/)?.[1],
    );
    expect(stryker).toBeGreaterThan(0);
    expect(stryker).toBeLessThan(job);
    expect(WORKFLOW).toMatch(/name: Floor\n {8}if: \$\{\{ !cancelled\(\) \}\}/);
    expect(WORKFLOW).toMatch(
      /actions\/upload-artifact@[0-9a-f]{40} # v[\d.]+\n {8}if: always\(\)\n {8}with:\n {10}name: mutation-\$\{\{ matrix\.name \}\}\n {10}path: reports\/mutation\/mutation\.json\n/,
    );
  });

  it("has a job for each file in the floor table, and the table has each mutated file", () => {
    const matrix = [...WORKFLOW.matchAll(/^ {10}- file: (\S+)$/gm)].map(
      (m) => m[1],
    );
    expect(matrix.sort()).toEqual(Object.keys(FLOORS).sort());
    expect(Object.keys(FLOORS).sort()).toEqual([...STRYKER.mutate].sort());
  });
});

describe("the test files a job runs", () => {
  it("run through the mutation vitest config, which Stryker is pointed at", () => {
    expect(STRYKER.vitest.configFile).toBe("vitest.mutation.config.ts");
    expect(read("vitest.mutation.config.ts")).toContain("BARDO_MUTATION_FILE");
  });

  it("are listed only for mutated files, and exist, so a rename cannot empty a job", () => {
    for (const [file, tests] of Object.entries(TESTS)) {
      expect(Object.keys(FLOORS), file).toContain(file);
      expect(tests.length, file).toBeGreaterThan(0);
      for (const t of tests) expect(() => read(t), t).not.toThrow();
    }
  });

  it("name every cli file, whose process tests would otherwise all run", () => {
    const cli = Object.keys(FLOORS).filter((f) =>
      f.startsWith("packages/cli/"),
    );
    expect(Object.keys(TESTS).sort()).toEqual(cli.sort());
  });
});

describe("a test list", () => {
  const cli = Object.keys(FLOORS).filter((f) => f.startsWith("packages/cli/"));
  it.each(cli)("%s has every test that runs it in this process", (file) => {
    const left = BIN_ONLY[file] ?? [];
    const missing = importers(file).filter(
      (t) => !TESTS[file]?.includes(t) && !left.includes(t),
    );
    expect(missing).toEqual([]);
  });
  it("leaves out only tests that import the file", () => {
    for (const [file, left] of Object.entries(BIN_ONLY))
      for (const t of left)
        expect(importers(file), `${file} ${t}`).toContain(t);
  });
});

describe("the mutation vitest config", () => {
  const tests = { "packages/cli/src/a.ts": ["packages/cli/test/a.test.ts"] };
  it("changes nothing outside a mutation job, keeping the build and tallies of a full run", () => {
    expect(mutationOverrides(undefined, tests)).toEqual({});
  });
  it("drops the global setup and narrows the include in a job", () => {
    expect(mutationOverrides("packages/cli/src/a.ts", tests)).toEqual({
      globalSetup: [],
      include: ["packages/cli/test/a.test.ts"],
    });
  });
  it("keeps the full include for a core file, still without the global setup", () => {
    expect(mutationOverrides("packages/core/src/x.ts", tests)).toEqual({
      globalSetup: [],
    });
  });
  it("refuses a cli file with no list rather than run every test", () => {
    expect(() => mutationOverrides("packages/cli/src/b.ts", tests)).toThrow(
      /no entry/,
    );
  });
});

describe("the floor table", () => {
  it("names only files that exist, with a floor at or below the score reached", () => {
    for (const [file, { reached, floor }] of Object.entries(FLOORS)) {
      expect(() => read(file), file).not.toThrow();
      if (reached !== null) expect(floor, file).toBeLessThanOrEqual(reached);
    }
  });

  it("has a measured score for each file, and a floor in the whole percent under it", () => {
    for (const [file, { reached, floor }] of Object.entries(FLOORS)) {
      expect(reached, file).not.toBeNull();
      expect(floor, file).toBe(Math.floor(reached ?? 0));
    }
  });
});

describe("the score check", () => {
  const floors = { "a.ts": { reached: 50, floor: 50 } };
  it("counts killed and timed out mutants as caught, ignored and uncompilable ones not at all", () => {
    const r = report([
      "Killed",
      "Timeout",
      "Survived",
      "NoCoverage",
      "Ignored",
      "CompileError",
    ]);
    expect(scoreOf(r, "a.ts")).toBe(50);
  });
  it("passes at the floor and fails below it", () => {
    expect(verdict(report(["Killed", "Survived"]), "a.ts", floors).ok).toBe(
      true,
    );
    expect(
      verdict(report(["Killed", "Survived", "Survived"]), "a.ts", floors).ok,
    ).toBe(false);
  });
  it("fails on a file with no floor or none in the report", () => {
    expect(() => verdict(report(["Killed"]), "b.ts", floors)).toThrow(
      /no floor/,
    );
    expect(() => scoreOf(report(["Killed"]), "b.ts")).toThrow(
      /not in the report/,
    );
  });
});
