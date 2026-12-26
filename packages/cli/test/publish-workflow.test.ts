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
      /permissions:\n {2}contents: read\n {2}actions: read\n {2}id-token: write\n/,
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

  it.skipIf(process.platform === "win32")(
    "takes only CI's push run on main of the tagged commit, not a pull request's green ci-ok",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "bardo-gate-"));
      try {
        // gh: every check run on the commit is green, and the push run on main is as RUN says
        writeFileSync(
          join(dir, "gh"),
          '#!/bin/sh\ncase "$2" in\n  "repos/o/r/actions/workflows/ci.yml/runs?head_sha=abc&event=push&branch=main") echo "$RUN" ;;\n  *) echo "completed success" ;;\nesac\n',
          { mode: 0o755 },
        );
        writeFileSync(join(dir, "sleep"), "#!/bin/sh\n", { mode: 0o755 });
        const gate = (RUN: string) =>
          spawnBounded(
            "bash",
            [
              fileURLToPath(
                new URL("../scripts/ci-passed.sh", import.meta.url),
              ),
            ],
            {
              env: {
                PATH: `${dir}:/usr/bin:/bin`,
                GITHUB_REPOSITORY: "o/r",
                GITHUB_SHA: "abc",
                RUN,
              },
            },
          ).status;
        expect(gate("completed success")).toBe(0);
        expect(gate("completed failure")).toBe(1);
        // no such run, as for a merged pull request's head commit
        expect(gate("null null")).toBe(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "never moves npm's latest back: an older version goes out under another tag",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "bardo-tag-"));
      try {
        const at = WORKFLOW.indexOf(
          "        run: |\n",
          WORKFLOW.indexOf("name: Publish (npm"),
        );
        writeFileSync(
          join(dir, "publish.sh"),
          WORKFLOW.slice(at + "        run: |\n".length).replace(
            /^ {10}/gm,
            "",
          ),
        );
        writeFileSync(join(dir, "node"), '#!/bin/sh\necho "$V"\n', {
          mode: 0o755,
        });
        writeFileSync(
          join(dir, "pnpm"),
          '#!/bin/sh\nif test "$1" = view; then echo 1.10.0; else echo "$@"; fi\n',
          { mode: 0o755 },
        );
        const tagOf = (V: string) =>
          spawnBounded("bash", ["-e", "publish.sh"], {
            cwd: dir,
            env: { PATH: `${dir}:/usr/bin:/bin`, V },
          }).stdout.trim();
        expect(tagOf("1.9.1")).toMatch(/--tag previous$/);
        expect(tagOf("1.11.0")).toMatch(/--tag latest$/);
        expect(tagOf("1.10.0")).toMatch(/--tag latest$/);
        // sort -V ranks a release candidate above its release
        expect(tagOf("2.0.0-rc.1")).toMatch(/--tag next$/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it("does not run the suite again: CI's ci-ok on the tagged commit must have succeeded, and the job's time fits what it runs", () => {
    // the whole suite in one job takes 26+ minutes of CI time and outgrew a 30-minute limit (#210)
    expect(WORKFLOW).not.toMatch(/pnpm check|vitest|pnpm test/);
    const script = read("../scripts/ci-passed.sh");
    expect(script).toContain(
      "actions/workflows/ci.yml/runs?head_sha=$sha&event=push&branch=main",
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
    expect(BUMP).toContain("conclusion == 'success' &&");
    expect(BUMP).toContain("workflow_run.event == 'push' &&");
    expect(BUMP).toContain("head_repository.full_name == github.repository");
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

  it.skipIf(process.platform === "win32")(
    "leaves a formula that already points at a newer version",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "bardo-bump-"));
      try {
        mkdirSync(join(dir, "Formula"));
        const formula =
          '  url "https://registry.npmjs.org/@bardo-ttrpg/cli/-/cli-1.10.0.tgz"\n';
        writeFileSync(join(dir, "Formula/bardo.rb"), formula);
        writeFileSync(join(dir, "curl"), "#!/bin/sh\nexit 22\n", {
          mode: 0o755,
        });
        writeFileSync(join(dir, "bump.sh"), script());
        const r = spawnBounded("bash", ["-e", "bump.sh"], {
          cwd: dir,
          env: { PATH: `${dir}:/usr/bin:/bin`, TAG: "v1.9.1" },
        });
        expect(r.status, r.stderr).toBe(0);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "leaves the formula alone for a release candidate",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "bardo-bump-"));
      try {
        writeFileSync(join(dir, "bump.sh"), script());
        const r = spawnBounded("bash", ["-e", "bump.sh"], {
          cwd: dir,
          env: { PATH: "/usr/bin:/bin", TAG: "v2.0.0-rc.1" },
        });
        expect(r.status, r.stderr).toBe(0);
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
      `packages/a${String.fromCharCode(0x2028)}b.ts`,
      `packages/a${String.fromCharCode(0x2029)}b.ts`,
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
    const needs = /^ {4}needs:\s*\[([^\]]*)\]/m
      .exec(gate)?.[1]
      ?.match(/[\w-]+/g);
    expect(needs?.sort()).toEqual(
      [...all.keys()].filter((j) => j !== "ci-ok").sort(),
    );
    expect(gate).toContain(`CHANGES: ${gh("needs.changes.result")}`);
    expect(gate).toContain(`CODE: ${gh("needs.changes.outputs.code")}`);
    expect(gate).toContain(`RESULTS: ${gh("join(needs.*.result, ' ')")}`);
    expect(gate).toContain(`EVENT: ${gh("github.event_name")}`);
    expect(gate).toContain(`MACOS: ${gh("needs.check-macos.result")}`);
    expect(gate).toContain(
      `WINDOWS: ${gh("needs.check-windows-properties.result")}`,
    );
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
      // fails closed: an empty or lost answer runs the tests. Two jobs also need their event.
      const event = {
        "check-macos": "push",
        "check-windows-properties": "push",
      }[id];
      const only = event ? `github.event_name == '${event}' && ` : "";
      expect(job, id).toContain(
        `\n    if: ${only}needs.changes.outputs.code != 'false'\n`,
      );
    }
  });

  it.skipIf(process.platform === "win32")(
    "diffs a push to main from the last green run, so a documentation push cannot pass over a failed one",
    () => {
      const step = /- id: paths\n[\s\S]*?run: \|\n((?: {10}.*\n)+)/.exec(
        jobs().get("changes") ?? "",
      )?.[1];
      const dir = mkdtempSync(join(tmpdir(), "bardo-paths-"));
      const run = (command: string, env: Record<string, string> = {}) =>
        spawnBounded("bash", ["-eo", "pipefail", "-c", command], {
          cwd: dir,
          env: { ...process.env, ...env },
        }).stdout.trim();
      const commit = (file: string) =>
        run(
          `mkdir -p docs packages/cli/scripts && echo x >> ${file} && git add -A && git -c user.name=t -c user.email=t@t commit -qm x && git rev-parse HEAD`,
        );
      run("git init -q");
      writeFileSync(join(dir, ".gitignore"), "bin/\npackages/\nout\n");
      const green = commit("docs/a.md");
      const failed = commit("code.ts");
      const docs = commit("docs/b.md");
      const later = commit("docs/c.md");
      mkdirSync(join(dir, "packages/cli/scripts"), { recursive: true });
      symlinkSync(
        fileURLToPath(new URL("../scripts/ci-paths.ts", import.meta.url)),
        join(dir, "packages/cli/scripts/ci-paths.ts"),
      );
      mkdirSync(join(dir, "bin"));
      const answer = (gh: string, event: string) => {
        // gh answers only the query for main's last green push run
        const asked =
          "run list --workflow ci.yml --branch main --event push --status success --limit 1 --json headSha --jq .[0].headSha";
        const script = `#!/bin/sh\n[ "$*" = "${asked}" ] || exit 1\n${gh}\n`;
        writeFileSync(join(dir, "bin/gh"), script, {
          mode: 0o755,
        });
        writeFileSync(join(dir, "out"), "");
        run(step ?? "false", {
          PATH: `${join(dir, "bin")}:${process.env["PATH"]}`,
          GITHUB_EVENT_NAME: event,
          GITHUB_OUTPUT: join(dir, "out"),
          BASE: failed,
          HEAD: docs,
        });
        return readFileSync(join(dir, "out"), "utf8").trim();
      };
      expect(answer(`echo ${green}`, "push")).toBe("code=true");
      expect(answer(`echo ${failed}`, "push")).toBe("code=false");
      // a re-run of a commit that is green, or older than the last green one, tests everything
      expect(answer(`echo ${docs}`, "push")).toBe("code=true");
      expect(answer(`echo ${later}`, "push")).toBe("code=true");
      expect(answer("exit 1", "push")).toBe("code=true");
      expect(answer("true", "push")).toBe("code=true");
      expect(answer("exit 1", "pull_request")).toBe("code=false");
      rmSync(dir, { recursive: true, force: true });
    },
  );

  /** The matrix entries of a job or workflow, each as its keys and values. */
  const entries = (job: string) => {
    const include = /^( +)include:\n((?:\1 .*\n|\n)+)/m.exec(job)?.[2] ?? "";
    return include
      .replace(/^ *#.*\n/gm, "")
      .split(/^ *- /m)
      .filter((e) => e.trim())
      .map((e) =>
        Object.fromEntries(
          [...e.matchAll(/([a-z]+): ([^,}\n]+?)(?= *[,}\n])/g)].map((m) => [
            m[1],
            m[2],
          ]),
        ),
      );
  };
  const MAC = read("../../../.github/workflows/macos-properties.yml");

  it("opens an issue when a scheduled macOS run fails or times out (which ends it cancelled)", () => {
    expect(MAC).toContain(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub expression, not a template
      "if: ${{ !cancelled() && needs.properties.result != 'success' && github.event_name == 'schedule' }}",
    );
    expect(MAC).toMatch(/needs: properties/);
    expect(MAC).toMatch(/issues: write/);
    expect(MAC).toMatch(/gh issue (create|comment)/);
  });
  const NONINTERFERENCE = readdirSync(new URL(".", import.meta.url))
    .filter((f) => /^noninterference-.*\.test\.ts$/.test(f))
    .map((f) => `packages/cli/test/${f}`)
    .sort();
  /** The test files the properties entries of `all` run, in the order of the names. */
  const played = (all: Record<string, string>[]) =>
    all
      .flatMap((e) => (e.files ?? "").split(" "))
      .flatMap((prefix) => NONINTERFERENCE.filter((f) => f.startsWith(prefix)))
      .sort();

  it("splits the other tests into shards, 3 on Windows and 2 elsewhere, none missing", () => {
    const rest = ["check", "check-macos"]
      .flatMap((id) => entries(jobs().get(id) ?? ""))
      .filter((e) => e.suite === "rest");
    const shards = new Map<string, string[]>();
    for (const e of rest) {
      const key = `${e.os} ${e.node}`;
      shards.set(key, [...(shards.get(key) ?? []), e.shard ?? ""]);
    }
    expect(Object.fromEntries(shards)).toEqual({
      "ubuntu-latest 22": ["1/2", "2/2"],
      "ubuntu-latest 24": ["1/2", "2/2"],
      "ubuntu-latest 26": ["1/2", "2/2"],
      "windows-latest 24": ["1/3", "2/3", "3/3"],
      "macos-latest 24": ["1/2", "2/2"],
    });
    const check = jobs().get("check") ?? "";
    expect(check).toContain(`--shard=${gh("matrix.shard")}`);
    // lint and typecheck once per system, not once per shard
    expect(check).toContain(
      "if: matrix.suite == 'rest' && startsWith(matrix.shard, '1/')\n        run: pnpm lint && pnpm typecheck\n",
    );
  });

  it("plays every property file once on Linux for every change, on Windows on a push, on macOS by schedule", () => {
    expect(NONINTERFERENCE.length).toBeGreaterThan(0);
    const all = jobs();
    const check = entries(all.get("check") ?? "");
    for (const node of ["22", "24", "26"]) {
      const mine = check.filter(
        (e) => e.os === "ubuntu-latest" && e.node === node && e.files,
      );
      expect(mine.map((e) => e.suite)).toEqual(["unseen", "gm", "direct"]);
      expect(played(mine)).toEqual(NONINTERFERENCE);
    }
    // no properties outside Linux in the job pull requests run
    for (const e of check.filter((e) => e.os !== "ubuntu-latest"))
      expect(e.suite).toBe("rest");
    for (const e of entries(all.get("check-macos") ?? ""))
      expect(e.suite).toBe("rest");
    for (const [os, job] of [
      ["windows-latest", all.get("check-windows-properties") ?? ""],
      ["macos-latest", MAC],
    ] as const) {
      const mine = entries(job);
      expect(mine.map((e) => e.os)).toEqual([os, os, os]);
      expect(mine.map((e) => e.suite)).toEqual(["unseen", "gm", "direct"]);
      expect(played(mine)).toEqual(NONINTERFERENCE);
    }
  });

  it("plays the macOS properties on a schedule or by hand, outside the CI a release waits for", () => {
    expect(MAC).toMatch(
      /on:\n {2}schedule:\n {4}- cron: .+\n {2}workflow_dispatch:\n\npermissions:\n {2}contents: read\n/,
    );
    // the second is the notify job's, which may only write issues
    expect(MAC.match(/permissions:/g)).toHaveLength(2);
    expect(MAC).not.toContain("ci-ok");
    expect(MAC).toMatch(/timeout-minutes: \d+\n/);
    expect(MAC).toMatch(/persist-credentials: false/);
    expect(MAC).toMatch(/- run: pnpm build\n/);
    expect(MAC).toContain(
      `- run: pnpm exec vitest run ${gh("matrix.files")}\n`,
    );
    const used = pins(MAC);
    expect(used.size).toBe(3);
    for (const [action, ref] of used)
      expect(ref, action).toBe(pins(CI).get(action));
  });

  it("names macOS in ci.yml only in the jobs for pushes to main", () => {
    const all = jobs();
    const mac = all.get("check-macos") ?? "";
    expect(entries(mac).map((e) => e.os)).toEqual([
      "macos-latest",
      "macos-latest",
    ]);
    // standalone names it too, in its push-only list (standalone.test.ts)
    for (const [id, job] of all)
      if (id !== "check-macos" && id !== "standalone")
        expect(job.replace(/#.*$/gm, ""), id).not.toMatch(/macos-latest/);
  });

  it("gives check-macos and check-windows-properties the same steps as check, so they cannot drift apart", () => {
    const all = jobs();
    const steps = (id: string) => {
      const job = all.get(id) ?? "";
      expect(job, id).toContain("\n    steps:\n");
      // a job's text runs up to the next one, so it ends with that one's lead comment
      return job
        .slice(job.indexOf("\n    steps:\n"))
        .replace(/(\n *#.*)*\s*$/, "");
    };
    expect(steps("check-macos")).toBe(steps("check"));
    expect(steps("check-windows-properties")).toBe(steps("check"));
  });

  // results in needs order: changes, check, check-windows-properties, check-macos, standalone,
  // oldest-node
  const results = (windows: string, macos: string) => [
    "success",
    "success",
    windows,
    macos,
    "success",
    "success",
  ];
  const gate = (windows: string, macos: string, event: string) =>
    gateFailure(
      "success",
      "true",
      results(windows, macos),
      event,
      macos,
      windows,
    );

  it("fails ci-ok closed: macOS and the Windows properties may be skipped on a pull request only", () => {
    expect(gate("success", "success", "push")).toBeNull();
    expect(gate("skipped", "skipped", "pull_request")).toBeNull();
    expect(gate("success", "skipped", "pull_request")).toBeNull();
    expect(gate("skipped", "success", "pull_request")).toBeNull();
    // a push leaves nothing out, and neither does an event nobody named
    for (const event of ["push", ""]) {
      expect(gate("success", "skipped", event), event).not.toBeNull();
      expect(gate("skipped", "success", event), event).not.toBeNull();
      expect(gate("skipped", "skipped", event), event).not.toBeNull();
    }
    // a result nobody passed is not an excuse for a skip
    expect(
      gateFailure(
        "success",
        "true",
        results("success", "skipped"),
        "pull_request",
      ),
    ).not.toBeNull();
    expect(
      gateFailure(
        "success",
        "true",
        results("skipped", "success"),
        "pull_request",
      ),
    ).not.toBeNull();
    // the excuses cover no other job
    expect(
      gateFailure(
        "success",
        "true",
        ["success", "skipped", "skipped", "skipped", "success", "success"],
        "pull_request",
        "skipped",
        "skipped",
      ),
    ).not.toBeNull();
    // a failed or cancelled job fails on both events, each of those two included
    for (const bad of ["failure", "cancelled"]) {
      expect(gate(bad, "success", "push")).not.toBeNull();
      expect(gate("success", bad, "push")).not.toBeNull();
      expect(gate(bad, "skipped", "pull_request")).not.toBeNull();
      expect(gate("skipped", bad, "pull_request")).not.toBeNull();
    }
    // documentation alone skips everything on both events
    for (const event of ["push", "pull_request"])
      expect(
        gateFailure(
          "success",
          "false",
          ["success", "skipped", "skipped", "skipped", "skipped", "skipped"],
          event,
          "skipped",
          "skipped",
        ),
      ).toBeNull();
  });

  it("runs the gate as a script with the event: each skip passes its own event only", () => {
    const script = fileURLToPath(
      new URL("../scripts/ci-paths.ts", import.meta.url),
    );
    const run = (event: string, windows: string, macos: string) =>
      spawnBounded(process.execPath, [script, "--gate"], {
        env: {
          ...process.env,
          CHANGES: "success",
          CODE: "true",
          RESULTS: results(windows, macos).join(" "),
          EVENT: event,
          WINDOWS: windows,
          MACOS: macos,
        },
      });
    for (const [event, windows, macos] of [
      ["push", "success", "success"],
      ["pull_request", "skipped", "skipped"],
    ] as const) {
      const good = run(event, windows, macos);
      expect([good.status, good.stdout]).toEqual([0, `${GATE_PASSED}\n`]);
    }
    const bad = run("push", "skipped", "skipped");
    expect(bad.status).toBe(1);
    expect(bad.stdout).not.toContain(GATE_PASSED);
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
