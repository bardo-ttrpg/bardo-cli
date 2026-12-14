import { readdirSync, readFileSync } from "node:fs";
import { posix, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  FLOORS,
  parseSpec,
  scoreOf,
  verdict,
} from "../scripts/mutation-floor.ts";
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
    // Windows lists commands\x.ts; the graph compares forward-slash paths, as the JSON lists hold them.
    .map((f) => f.replaceAll(sep, "/"))
    .map((f) => {
      const imports = [
        ...read(`packages/cli/src/${f}`).matchAll(
          /from "(\.[^"]+)"|import\("(\.[^"]+)"\)/g,
        ),
      ].map((m) =>
        posix
          .join("packages/cli/src", posix.dirname(f), m[1] ?? m[2] ?? "")
          .replace(/\.js$/, ".ts"),
      );
      return [posix.join("packages/cli/src", f), imports] as const;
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

const report = (statuses: string[], lines: number[] = []) => ({
  files: {
    "a.ts": {
      mutants: statuses.map((status, i) => ({
        status,
        location: { start: { line: lines[i] ?? 1 } },
      })),
    },
  },
});

/** Pending: floors not yet filled in from a run, so they may have no score. Empty it once they are. */
const PENDING: string[] = ["packages/core/src/commands/brief.ts"];

const jobs: { name: string; file: string; mutate: string }[] = JSON.parse(
  read("packages/cli/scripts/mutation-jobs.json"),
);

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
      /stryker run --mutate \$\{\{ matrix\.mutate \}\} --ignoreStatic --dryRunTimeoutMinutes 30 --concurrency 3 /,
    );
    expect(WORKFLOW).toContain("fail-fast: false");
    expect(WORKFLOW).toMatch(
      /env:\n {10}BARDO_MUTATION_FILE: \$\{\{ matrix\.file \}\}\n {8}run: pnpm exec stryker/,
    );
    expect(WORKFLOW).toMatch(/mutation-floor\.ts \$\{\{ matrix\.mutate \}\}/);
    expect(WORKFLOW).not.toMatch(/\|\| *true|continue-on-error/);
  });

  it("never cancels a run, keeps the report and gives Stryker less time than the job", () => {
    expect(WORKFLOW).toMatch(
      /concurrency:\n {2}group: mutation\n {2}cancel-in-progress: false\n/,
    );
    const job = Number(
      WORKFLOW.match(
        /\n {2}mutate:(?:\n {4}.+)*?\n {4}timeout-minutes: (\d+)/,
      )?.[1],
    );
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

  it("has a job for each entry in the floor table, and the table has each mutated file", () => {
    expect(jobs.map((j) => j.mutate).sort()).toEqual(
      Object.keys(FLOORS).sort(),
    );
    expect(new Set(jobs.map((j) => j.name)).size).toBe(jobs.length);
    for (const j of jobs) expect(parseSpec(j.mutate).file, j.name).toBe(j.file);
    expect([...new Set(jobs.map((j) => j.file))].sort()).toEqual(
      [...STRYKER.mutate].sort(),
    );
  });

  it("runs by hand one job or a list of them, and the schedule runs all", () => {
    expect(WORKFLOW).toMatch(
      /workflow_dispatch:\n {4}inputs:\n {6}only:\n(?: {8}.+\n)*? {8}default: ""\n/,
    );
    expect(WORKFLOW).toMatch(/\n {2}mutate:\n {4}needs: plan\n/);
    expect(WORKFLOW).toContain(
      "include: $" + "{{ fromJSON(needs.plan.outputs.matrix) }}",
    );
    expect(WORKFLOW).toContain("mutation-jobs.json");
    expect(WORKFLOW).toContain("ONLY: $" + "{{ inputs.only }}");
    expect(WORKFLOW).not.toMatch(/if: .*matrix\./);
  });

  it("splits store.ts by lines: parts that meet, from line 1 to past its last", () => {
    const lines = read("packages/cli/src/store.ts").split("\n").length;
    const parts = jobs
      .filter((j) => j.file === "packages/cli/src/store.ts")
      .map((j) => parseSpec(j.mutate).range);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]?.[0]).toBe(1);
    parts.forEach((r, i) => {
      expect(r, `part ${i + 1}`).toBeDefined();
      const next = parts[i + 1];
      if (next !== undefined) expect(next[0]).toBe((r?.[1] ?? 0) + 1);
    });
    expect(parts.at(-1)?.[1]).toBeGreaterThanOrEqual(lines);
  });

  it("cuts store.ts only where a declaration starts, so a cut moves with the file", () => {
    const src = read("packages/cli/src/store.ts").split("\n");
    for (const j of jobs.filter((j) => j.file.endsWith("store.ts")).slice(1)) {
      const first = Number(/:(\d+)-/.exec(j.mutate)?.[1]);
      expect(src[first - 1], `${j.name} starts at line ${first}`).toMatch(
        /^ {0,4}(?:export |const |let |function |async function )/,
      );
    }
  });

  it("gives every part of store.ts the one test list of the file", () => {
    for (const j of jobs.filter((j) => j.file.endsWith("store.ts")))
      expect(TESTS[j.file], j.name).toBeDefined();
    expect(Object.keys(TESTS)).not.toContain("packages/cli/src/store.ts:1-693");
  });
});

describe("the test files a job runs", () => {
  it("run through the mutation vitest config, which Stryker is pointed at", () => {
    expect(STRYKER.vitest.configFile).toBe("vitest.mutation.config.ts");
    expect(read("vitest.mutation.config.ts")).toContain("BARDO_MUTATION_FILE");
  });

  it("are listed only for mutated files, and exist, so a rename cannot empty a job", () => {
    for (const [file, tests] of Object.entries(TESTS)) {
      expect(
        jobs.map((j) => j.file),
        file,
      ).toContain(file);
      expect(tests.length, file).toBeGreaterThan(0);
      for (const t of tests) expect(() => read(t), t).not.toThrow();
    }
  });

  it("name every cli file, whose process tests would otherwise all run", () => {
    const cli = [...new Set(jobs.map((j) => j.file))].filter((f) =>
      f.startsWith("packages/cli/"),
    );
    expect(Object.keys(TESTS).sort()).toEqual(cli.sort());
  });
});

describe("a test list", () => {
  const cli = [...new Set(jobs.map((j) => j.file))].filter((f) =>
    f.startsWith("packages/cli/"),
  );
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
      expect(() => read(parseSpec(file).file), file).not.toThrow();
      if (reached !== null) expect(floor, file).toBeLessThanOrEqual(reached);
    }
  });

  it("has a measured score for each entry but the pending ones, and a floor in the whole percent under it", () => {
    for (const [file, { reached, floor }] of Object.entries(FLOORS)) {
      if (PENDING.includes(file)) {
        expect(reached, file).toBeNull();
        continue;
      }
      expect(reached, file).not.toBeNull();
      expect(floor, file).toBe(Math.floor(reached ?? 0));
    }
  });
});

describe("the score check", () => {
  it("scores a range of lines by the mutants that start in it", () => {
    const r = report(["Killed", "Survived", "Killed", "Killed"], [1, 5, 6, 9]);
    expect(scoreOf(r, "a.ts")).toBe(75);
    expect(scoreOf(r, "a.ts:1-5")).toBe(50);
    expect(scoreOf(r, "a.ts:6-99999")).toBe(100);
    expect(() => scoreOf(r, "a.ts:20-30")).toThrow(/no scored mutants/);
  });
  it("passes an entry not measured yet, saying so", () => {
    const pending = { "a.ts": { reached: null, floor: 0 } };
    const v = verdict(report(["Survived"]), "a.ts", pending);
    expect(v.ok).toBe(true);
    expect(v.pending).toBe(true);
  });
  it("splits a spec into a file and a range", () => {
    expect(parseSpec("a/b.ts")).toEqual({ file: "a/b.ts", range: undefined });
    expect(parseSpec("a/b.ts:3-40")).toEqual({
      file: "a/b.ts",
      range: [3, 40],
    });
  });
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
