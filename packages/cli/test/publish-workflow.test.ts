import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GATE_PASSED, gateFailure, runsFor } from "../scripts/ci-paths.ts";
import { spawnBounded } from "./helpers.ts";

const read = (p: string) =>
  readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const WORKFLOW = read("../../../.github/workflows/publish.yml");
const CI = read("../../../.github/workflows/ci.yml");

const pins = (yml: string) =>
  new Map(
    [...yml.matchAll(/uses: ([\w./-]+)@(\S+)/g)].map((m) => [m[1], m[2]]),
  );

describe("the npm publish workflow", () => {
  it("runs only on a pushed version tag", () => {
    expect(WORKFLOW).toMatch(/on:\n {2}push:\n {4}tags: \["v\*"\]\n/);
    expect(WORKFLOW).not.toMatch(/pull_request|workflow_dispatch|branches:/);
  });

  it("gets an OIDC token for npm trusted publishing and nothing else", () => {
    expect(WORKFLOW).toMatch(
      /permissions:\n {2}contents: read\n {2}checks: read\n {2}id-token: write\n/,
    );
    expect(WORKFLOW).not.toMatch(/NPM_TOKEN|NODE_AUTH_TOKEN|secrets\./);
    expect(WORKFLOW.match(/permissions:/g)).toHaveLength(1);
    expect(WORKFLOW).toMatch(/persist-credentials: false/);
  });

  it("never skips or ignores a step", () => {
    expect(WORKFLOW).not.toMatch(/\|\| *true|continue-on-error|^\s*if:/m);
  });

  it("pins every action to a commit SHA, the same ones CI uses", () => {
    const used = pins(WORKFLOW);
    expect(used.size).toBeGreaterThan(0);
    for (const [action, ref] of used) {
      expect(ref, action).toMatch(/^[0-9a-f]{40}$/);
      expect(ref, action).toBe(pins(CI).get(action));
    }
    expect(WORKFLOW).toMatch(/runs-on: ubuntu-latest/);
  });

  it("refuses a tag off main or not naming the package's version, checks the changelog and CI, then publishes with pnpm", () => {
    const steps = WORKFLOW.slice(WORKFLOW.indexOf("steps:"));
    const order = [
      'git merge-base --is-ancestor "$GITHUB_SHA" origin/main',
      "pnpm install --frozen-lockfile",
      'test "$GITHUB_REF_NAME" = "v$(node -p',
      "node packages/cli/scripts/release.ts --check",
      "bash packages/cli/scripts/ci-passed.sh",
      "pnpm build",
      "scripts/smoke.ts",
      "pnpm publish --access public --no-git-checks",
    ].map((s) => steps.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(steps).toMatch(/working-directory: packages\/cli/);
    expect(steps).not.toMatch(/\bnpm (publish|install|ci)\b/);
  });

  it("does not run the suite again: CI's ci-ok on the tagged commit must have succeeded, and the job's time fits what it runs", () => {
    // the whole suite in one job takes 26+ minutes of CI time and outgrew a 30-minute limit (#210)
    expect(WORKFLOW).not.toMatch(/pnpm check|vitest|pnpm test/);
    const script = read("../scripts/ci-passed.sh");
    expect(script).toContain(
      "commits/$sha/check-runs?check_name=ci-ok&filter=latest",
    );
    // a tag run by hand names its own commit; otherwise the pushed one
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell parameter expansion in the script, not a template
    expect(script).toContain('sha="${TAG_SHA:-$GITHUB_SHA}"');
    expect(script).toMatch(/"completed success"\) exit 0/);
    // anything else that has completed, failed or cancelled or skipped, stops the job
    expect(script).toMatch(/"completed "\*\).*exit 1/);
    expect(script).toMatch(/\nexit 1\n$/);
    const minutes = Number(/timeout-minutes: (\d+)/.exec(WORKFLOW)?.[1]);
    const waited = Number(/seq 1 (\d+)/.exec(script)?.[1]);
    // the wait for CI, with the install, build and smoke test at ten minutes, fits with room to spare
    expect(waited + 10).toBeLessThanOrEqual(minutes);
    expect(minutes).toBeGreaterThanOrEqual(2 * 10);
  });
});

describe("the Homebrew bump workflow", () => {
  const BUMP = read("../../../.github/workflows/homebrew.yml");

  it("runs only after a Publish run that succeeded", () => {
    expect(BUMP).toMatch(
      /on:\n {2}workflow_run:\n {4}workflows: \[Publish\]\n {4}types: \[completed\]\n\n/,
    );
    expect(BUMP).toMatch(
      /if: github\.event\.workflow_run\.conclusion == 'success'\n/,
    );
    expect(BUMP).not.toMatch(/pull_request|workflow_dispatch|push:/);
  });

  it("holds no token permissions, and its one secret is the tap's deploy key, for checking the tap out", () => {
    expect(BUMP).toMatch(/^permissions: \{\}\n/m);
    expect(BUMP.match(/permissions:/g)).toHaveLength(1);
    expect(BUMP).not.toMatch(/id-token|NPM_TOKEN|NODE_AUTH_TOKEN/);
    expect(BUMP.match(/secrets\.\w+/g)).toEqual([
      "secrets.HOMEBREW_TAP_DEPLOY_KEY",
    ]);
    expect(BUMP).toMatch(
      /repository: bardo-ttrpg\/homebrew-tap\n {10}ssh-key: \$\{\{ secrets\.HOMEBREW_TAP_DEPLOY_KEY \}\}\n/,
    );
  });

  it("reads the tag through env, and bumps only a version tag", () => {
    expect(
      [...BUMP.matchAll(/\$\{\{ (github\.event\.[^}]*?) \}\}/g)].map(
        (m) => m[1],
      ),
    ).toEqual(["github.event.workflow_run.head_branch"]);
    expect(BUMP).toMatch(
      / {10}TAG: \$\{\{ github\.event\.workflow_run\.head_branch \}\}\n/,
    );
    expect(BUMP).toMatch(/\[\[ "\$TAG" =~ \^v\[0-9\]\+/);
  });

  /** The bump step's script, as the runner writes it to a file. */
  const script = () => {
    const at = BUMP.indexOf("        run: |\n");
    return BUMP.slice(at + "        run: |\n".length)
      .split("\n")
      .filter((l) => l.startsWith("          ") || l === "")
      .map((l) => l.slice(10))
      .join("\n");
  };

  it("hashes the tarball only once it is downloaded whole, waiting up to 10 minutes for it", () => {
    const s = script();
    expect(s).toMatch(/^set -euo pipefail\n/);
    expect(s).not.toMatch(/curl[^\n]*\|/);
    const retry =
      /--retry (\d+) --retry-delay (\d+) --retry-all-errors -o cli\.tgz "\$url"/.exec(
        s,
      );
    expect(Number(retry?.[1]) * Number(retry?.[2])).toBeGreaterThanOrEqual(600);
    expect(s.indexOf("test -s cli.tgz")).toBeLessThan(
      s.indexOf("sha256sum cli.tgz"),
    );
    expect(
      Number(/timeout-minutes: (\d+)/.exec(BUMP)?.[1]) * 60,
    ).toBeGreaterThan(600 + 60);
  });

  it.skipIf(process.platform === "win32")(
    "stops, writing nothing, when the tarball cannot be downloaded",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "bardo-bump-"));
      try {
        mkdirSync(join(dir, "bin"));
        mkdirSync(join(dir, "Formula"));
        const formula =
          '  url "https://example.invalid/old.tgz"\n  sha256 "' +
          "a".repeat(64) +
          '"\n';
        writeFileSync(join(dir, "Formula/bardo.rb"), formula);
        // curl as it fails on a 404: no file, exit 22; git must never be reached
        writeFileSync(join(dir, "bin/curl"), "#!/bin/sh\nexit 22\n", {
          mode: 0o755,
        });
        writeFileSync(
          join(dir, "bin/git"),
          "#!/bin/sh\necho git ran >&2\nexit 1\n",
          { mode: 0o755 },
        );
        writeFileSync(join(dir, "bump.sh"), script());
        const r = spawnBounded("bash", ["-e", "bump.sh"], {
          cwd: dir,
          env: { PATH: `${join(dir, "bin")}:/usr/bin:/bin`, TAG: "v9.9.9" },
        });
        expect(r.status).not.toBe(0);
        expect(r.stderr).not.toMatch(/git ran/);
        expect(readFileSync(join(dir, "Formula/bardo.rb"), "utf8")).toBe(
          formula,
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it("pins every action to the commit SHA CI uses", () => {
    const used = pins(BUMP);
    expect(used.size).toBe(1);
    for (const [action, ref] of used)
      expect(ref, action).toBe(pins(CI).get(action));
  });
});

describe("the CI path filter", () => {
  it("runs CI for every documentation file a test or script reads, and skips the rest", () => {
    const sources = [
      ...readdirSync(new URL(".", import.meta.url), { recursive: true }),
      ...readdirSync(new URL("../scripts", import.meta.url)).map(
        (f) => `../scripts/${f}`,
      ),
    ].filter((f) => /\.(ts|mjs)$/.test(String(f)));
    const read = new Set<string>();
    for (const f of sources)
      for (const m of readFileSync(
        new URL(String(f).split("\\").join("/"), import.meta.url),
        "utf8",
      ).matchAll(/"\.\.\/\.\.\/\.\.\/([\w./-]+\.(?:md|yml))"/g))
        read.add(m[1] ?? "");
    expect([...read]).toEqual(
      expect.arrayContaining(["README.md", "docs/perception.md"]),
    );
    for (const p of read) expect(runsFor(p), p).toBe(true);
    for (const p of [
      "docs/campaigns.md",
      "docs/agents.md",
      "src/x.ts",
      "examples/a/b.md",
      "packages/cli/test/fixtures/x.md",
      "changes/a-branch.md",
      "LICENSE",
    ])
      expect(runsFor(p), p).toBe(true);
    for (const p of [
      "GLOSSARY.md",
      "docs/adr/0001.md",
      ".claude/skills/x/SKILL.md",
    ])
      expect(runsFor(p), p).toBe(false);
  });

  /** A GitHub Actions expression as a workflow writes it: `${{ e }}`. */
  const gh = (e: string) => `\${{ ${e} }}`;

  /** The jobs of ci.yml, by id, each with its text up to the next job. */
  const jobs = () => {
    const body = CI.slice(CI.indexOf("\njobs:\n"));
    const parts = body.split(/^ {2}(?=[\w-]+:$)/m).slice(1);
    return new Map(parts.map((p) => [p.slice(0, p.indexOf(":")), p]));
  };

  it("always reports ci-ok, the one check a merge needs, even when the tests are skipped", () => {
    // a path filter on the trigger would leave ci-ok missing on a documentation-only pull request
    const on = CI.slice(0, CI.indexOf("permissions:"));
    expect(on).not.toMatch(/paths/);
    const all = jobs();
    const gate = all.get("ci-ok") ?? "";
    expect(gate).toMatch(/^ {4}name: ci-ok$/m);
    // always(), not !cancelled(): a cancelled run then ends with ci-ok red, never skipped
    expect(gate).toMatch(/^ {4}if: always\(\)$/m);
    const needs = gate.match(/^ {4}needs: \[(.*)\]$/m)?.[1]?.split(", ");
    expect(needs?.sort()).toEqual(
      [...all.keys()].filter((j) => j !== "ci-ok").sort(),
    );
    expect(gate).toContain(`CHANGES: ${gh("needs.changes.result")}`);
    expect(gate).toContain(`CODE: ${gh("needs.changes.outputs.code")}`);
    expect(gate).toContain(`RESULTS: ${gh("join(needs.*.result, ' ')")}`);
    expect(gate).toContain(`EVENT: ${gh("github.event_name")}`);
    expect(gate).toContain(`MACOS: ${gh("needs.check-macos.result")}`);
    expect(gate).toContain("node packages/cli/scripts/ci-paths.ts --gate");
  });

  it("passes ci-ok only when the changes job answered and every job passed, or was skipped for documentation", () => {
    const docs = ["success", "skipped", "skipped", "skipped"];
    const code = ["success", "success", "success", "success"];
    expect(gateFailure("success", "false", docs)).toBeNull();
    expect(gateFailure("success", "true", code)).toBeNull();
    for (const [changes, out, results] of [
      // the tests were skipped though code changed
      ["success", "true", docs],
      // the changes job lost its answer, failed or was cancelled
      ["success", "", docs],
      ["failure", "", ["failure", "skipped", "skipped", "skipped"]],
      ["cancelled", "false", docs],
      // a job failed, was cancelled or timed out
      ["success", "true", ["success", "failure", "success", "success"]],
      ["success", "true", ["success", "success", "cancelled", "success"]],
      ["success", "false", ["success", "skipped", "failure", "skipped"]],
    ] as const)
      expect(
        gateFailure(changes, out, results),
        `${changes} ${out} ${results}`,
      ).not.toBeNull();
  });

  it("runs every test job unless the changes job said no path runs them", () => {
    const all = jobs();
    const changes = all.get("changes") ?? "";
    // a moved file counts at its old path too, and a failed git diff fails the step
    expect(changes).toContain(
      "git -c core.quotePath=false diff --name-only --no-renames",
    );
    expect(changes).toContain("node packages/cli/scripts/ci-paths.ts");
    expect(changes).toMatch(/^ {8}shell: bash$/m);
    expect(changes).toMatch(/^ {10}fetch-depth: 0$/m);
    for (const [id, job] of all) {
      if (id === "changes" || id === "ci-ok") continue;
      expect(job, id).toMatch(/^ {4}needs: changes$/m);
      // fails closed: an empty or lost answer runs the tests. The macOS job also needs a pull request.
      const only =
        id === "check-macos" ? "github.event_name == 'pull_request' && " : "";
      expect(job, id).toContain(
        `\n    if: ${only}needs.changes.outputs.code != 'false'\n`,
      );
    }
  });

  it("runs the macOS jobs on pull requests only, and no other job names macOS", () => {
    const all = jobs();
    const mac = all.get("check-macos") ?? "";
    expect(mac).toMatch(
      /^ {4}name: check \(\$\{\{ matrix\.os \}\}, node \$\{\{ matrix\.node \}\}, \$\{\{ matrix\.suite \}\}\)$/m,
    );
    const names = (j: string) =>
      [...j.matchAll(/^ {10}- (?:\{ )?os: (\S+?),?\s/gm)].map((m) => m[1]);
    const suites = (j: string) =>
      [...j.matchAll(/suite: (\w+)/g)].map((m) => m[1]);
    expect(names(mac).length).toBeGreaterThan(0);
    expect(new Set(names(mac))).toEqual(new Set(["macos-latest"]));
    // the same suites run on macOS as on Windows
    const win = (all.get("check") ?? "")
      .split(/^ {10}- /m)
      .filter((e) => e.includes("os: windows-latest"));
    expect(suites(mac).sort()).toEqual(suites(win.join("\n")).sort());
    expect((all.get("check") ?? "").replace(/#.*$/gm, "")).not.toContain(
      "macos",
    );
    // standalone names it too, in its pull-request-only list (standalone.test.ts)
    for (const [id, job] of all)
      if (id !== "check-macos" && id !== "standalone")
        expect(job.replace(/#.*$/gm, ""), id).not.toMatch(/macos-latest/);
  });

  it("gives check-macos the same steps as check, so the two cannot drift apart", () => {
    const all = jobs();
    const steps = (id: string) => {
      const job = all.get(id) ?? "";
      expect(job, id).toContain("\n    steps:\n");
      return job.slice(job.indexOf("\n    steps:\n")).trimEnd();
    };
    expect(steps("check-macos")).toBe(steps("check"));
  });

  it("fails ci-ok closed: a skipped macOS job passes on a push only, a failed or cancelled one never", () => {
    // results in needs order: changes, check, check-macos, standalone, oldest-node
    const pushed = ["success", "success", "skipped", "success", "success"];
    expect(
      gateFailure("success", "true", pushed, "push", "skipped"),
    ).toBeNull();
    // on a pull request the same skip fails, whether the event is named or lost
    for (const event of ["pull_request", ""])
      expect(
        gateFailure("success", "true", pushed, event, "skipped"),
        event,
      ).not.toBeNull();
    // a macOS result nobody passed is not an excuse for a skip
    expect(gateFailure("success", "true", pushed, "push", "")).not.toBeNull();
    // the excuse covers one skipped job, not another one
    expect(
      gateFailure(
        "success",
        "true",
        ["success", "skipped", "skipped", "success", "success"],
        "push",
        "skipped",
      ),
    ).not.toBeNull();
    // a failed or cancelled job fails on both events, the macOS job included
    for (const event of ["push", "pull_request"])
      for (const bad of ["failure", "cancelled"]) {
        for (const at of [1, 2, 3, 4]) {
          const r = [...pushed];
          r[at] = bad;
          expect(
            gateFailure("success", "true", r, event, r[2] ?? ""),
            `${event} ${bad} ${at}`,
          ).not.toBeNull();
        }
      }
    // a pull request with every job passed passes
    expect(
      gateFailure(
        "success",
        "true",
        ["success", "success", "success", "success", "success"],
        "pull_request",
        "success",
      ),
    ).toBeNull();
    // documentation alone skips everything on both events
    for (const event of ["push", "pull_request"])
      expect(
        gateFailure(
          "success",
          "false",
          ["success", "skipped", "skipped", "skipped", "skipped"],
          event,
          "skipped",
        ),
      ).toBeNull();
  });

  it("runs the gate as a script with the event: a skipped macOS job passes a push, fails a pull request", () => {
    const script = fileURLToPath(
      new URL("../scripts/ci-paths.ts", import.meta.url),
    );
    const run = (event: string) =>
      spawnBounded(process.execPath, [script, "--gate"], {
        env: {
          ...process.env,
          CHANGES: "success",
          CODE: "true",
          RESULTS: "success success skipped success success",
          EVENT: event,
          MACOS: "skipped",
        },
      });
    const push = run("push");
    expect([push.status, push.stdout]).toEqual([0, `${GATE_PASSED}\n`]);
    const pr = run("pull_request");
    expect(pr.status).toBe(1);
    expect(pr.stdout).not.toContain(GATE_PASSED);
  });

  it("lets every push to main finish its tests: only a pull request's newer push cancels the older run", () => {
    // a push to main is a group of its own, so no later push cancels it or replaces it while it waits
    expect(CI).toContain(
      `group: ci-${gh("github.workflow")}-${gh("github.event_name == 'pull_request' && github.ref || github.sha")}`,
    );
    expect(CI).toMatch(/^ {2}cancel-in-progress: true$/m);
  });

  it("passes ci-ok only on the gate's own words, so a gate that never ran fails it", () => {
    const gate = jobs().get("ci-ok") ?? "";
    expect(gate).toContain(`[ "$out" = "${GATE_PASSED}" ]`);
    const script = fileURLToPath(
      new URL("../scripts/ci-paths.ts", import.meta.url),
    );
    const run = (env: Record<string, string>) =>
      spawnBounded(process.execPath, [script, "--gate"], {
        env: { ...process.env, ...env },
      });
    const pass = run({
      CHANGES: "success",
      CODE: "false",
      RESULTS: "success skipped skipped skipped",
    });
    expect([pass.status, pass.stdout]).toEqual([0, `${GATE_PASSED}\n`]);
    const fail = run({
      CHANGES: "success",
      CODE: "true",
      RESULTS: "success failure success success",
    });
    expect(fail.status).toBe(1);
    expect(fail.stdout).not.toContain(GATE_PASSED);
    // no results at all is a broken workflow, never a pass
    expect(gateFailure("success", "true", [])).not.toBeNull();
  });

  it("reads the changed paths from stdin and prints the job's output, also through a link", () => {
    const script = fileURLToPath(
      new URL("../scripts/ci-paths.ts", import.meta.url),
    );
    const out = (input: string, path = script) => {
      const r = spawnBounded(process.execPath, [path], { input });
      expect(r.status, r.stderr).toBe(0);
      return r.stdout;
    };
    expect(out("docs/adr/0009.md\nGLOSSARY.md\n")).toBe("code=false\n");
    expect(out("docs/adr/0009.md\npackages/core/src/x.ts\n")).toBe(
      "code=true\n",
    );
    expect(out("")).toBe("code=false\n");
    if (process.platform !== "win32") {
      const dir = mkdtempSync(join(tmpdir(), "bardo-ci-paths-"));
      try {
        symlinkSync(script, join(dir, "ci-paths.ts"));
        expect(out("src/x.ts\n", join(dir, "ci-paths.ts"))).toBe("code=true\n");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});

describe("the weekly deep properties workflow", () => {
  const DEEP = read("../../../.github/workflows/deep-properties.yml");
  it("runs 40 random plays a property on a schedule or by hand, with CI's pinned actions", () => {
    expect(DEEP).toMatch(
      /on:\n {2}schedule:\n {4}- cron: .+\n {2}workflow_dispatch:\n/,
    );
    expect(DEEP).toMatch(
      /run: pnpm exec vitest run packages\/cli\/test\/noninterference-\n {8}env:\n {10}NONINTERFERENCE_RUNS: 40\n/,
    );
    const used = pins(DEEP);
    expect(used.size).toBe(3);
    for (const [action, ref] of used)
      expect(ref, action).toBe(pins(CI).get(action));
  });
});

describe("the weekly audit workflow", () => {
  const AUDIT = read("../../../.github/workflows/audit.yml");
  it("runs pnpm audit on a schedule or by hand, read-only, with a timeout and CI's pinned actions", () => {
    expect(AUDIT).toMatch(
      /on:\n {2}schedule:\n {4}- cron: .+\n {2}workflow_dispatch:\n/,
    );
    expect(AUDIT).toMatch(/permissions:\n {2}contents: read\n/);
    expect(AUDIT).toMatch(/timeout-minutes: \d+\n/);
    expect(AUDIT).toMatch(/- run: pnpm audit\n/);
    for (const [action, ref] of pins(AUDIT))
      expect(ref, action).toBe(pins(CI).get(action));
  });
});
