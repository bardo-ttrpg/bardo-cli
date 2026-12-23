// bardo as one executable with Node inside, for players without Node.js. The release builds it on
// each system and plays it there with scripts/smoke.ts; here the smoke play runs on the bundle,
// and the workflows that build it are held to the publish workflow's rules.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENTRY } from "./helpers.ts";

const read = (p: string) =>
  readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const WORKFLOW = read("../../../.github/workflows/standalone.yml");
const CI = read("../../../.github/workflows/ci.yml");
const SMOKE = fileURLToPath(new URL("../scripts/smoke.ts", import.meta.url));
const pins = (yml: string) =>
  new Map(
    [...yml.matchAll(/uses: ([\w./-]+)@(\S+)/g)].map((m) => [m[1], m[2]]),
  );

/** The text of every `run:` step in a workflow, one-line values and `|` blocks alike. */
const runScripts = (yml: string) => {
  const lines = yml.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:- )?run: ?(.*)$/.exec(lines[i] ?? "");
    if (!m) continue;
    const indent = (m[1] ?? "").length;
    const body = [m[2] ?? ""];
    while (i + 1 < lines.length) {
      const next = lines[i + 1] ?? "";
      if (next.trim() !== "" && next.length - next.trimStart().length <= indent)
        break;
      body.push(next);
      i++;
    }
    out.push(body.join("\n"));
  }
  return out;
};

describe("the standalone bardo", () => {
  it("the smoke play passes on the bundle, and fails on a bardo that answers wrong", () => {
    expect(
      execFileSync(process.execPath, [SMOKE, process.execPath, ENTRY], {
        encoding: "utf8",
      }),
    ).toMatch(/plays\n$/);
    // `node -e` answers no move as bardo would
    expect(() =>
      execFileSync(process.execPath, [SMOKE, process.execPath, "-e", ""], {
        stdio: "pipe",
      }),
    ).toThrow();
  });

  it("is played in CI with the oldest Node its engines allow, as the MCP server is", () => {
    const job = CI.slice(CI.indexOf("\n  oldest-node:"));
    for (const pkg of ["../package.json", "../../mcp/package.json"])
      expect(JSON.parse(read(pkg)).engines.node).toBe(">=22");
    expect(job).toContain("node-version: 22.0.0");
    expect(job).toContain(
      'node packages/cli/scripts/smoke.ts "$OLDEST_NODE" packages/cli/dist/bardo.mjs',
    );
    expect(job).toContain('"$OLDEST_NODE" packages/mcp/dist/bardo-mcp.mjs');
  });

  it("is built with one exact Node, the same in CI and in the release, and played before it ships", () => {
    const node = /node-version: (\S+)/;
    const job = CI.slice(CI.indexOf("\n  standalone:"));
    expect(WORKFLOW.match(node)?.[1]).toMatch(/^26\.\d+\.\d+$/);
    expect(job.match(node)?.[1]).toBe(WORKFLOW.match(node)?.[1]);
    // the programs carry this Node: never older than its last security release (26.15.0)
    const minor = Number(WORKFLOW.match(node)?.[1]?.split(".")[1]);
    expect(minor).toBeGreaterThanOrEqual(15);
    for (const yml of [WORKFLOW, job]) {
      const steps = [
        "pnpm build",
        "node packages/cli/scripts/standalone.ts",
        "node packages/cli/scripts/smoke.ts packages/cli/build/standalone/bardo",
      ].map((s) => yml.indexOf(s));
      expect(steps.every((i) => i >= 0)).toBe(true);
      expect(steps).toEqual([...steps].sort((a, b) => a - b));
    }
    // macOS only on a push to main: on a pull request, Linux and Windows
    expect(job).toContain(
      `os: \${{ fromJSON(github.event_name == 'push' && '["ubuntu-latest", "windows-latest", "macos-latest"]' || '["ubuntu-latest", "windows-latest"]') }}`,
    );
  });

  it("is released for five systems, only on a version tag off main, attached by the one job that may write", () => {
    expect(WORKFLOW).toMatch(
      /on:\n {2}push:\n {4}tags: \["v\*"\]\n {2}workflow_dispatch:\n {4}inputs:\n {6}tag:\n(?: {8}.+\n)*? {8}required: true\n/,
    );
    expect(WORKFLOW).not.toMatch(/pull_request|branches:/);
    expect(WORKFLOW).toMatch(/^permissions: \{\}\n/m);
    expect(WORKFLOW).not.toMatch(/secrets\.|\|\| *true|continue-on-error/);
    const targets = [...WORKFLOW.matchAll(/target: ([\w-]+), os: /g)].map(
      (m) => m[1],
    );
    expect(targets).toEqual([
      "linux-x64",
      "linux-arm64",
      "darwin-arm64",
      "darwin-x64",
      "win32-x64",
    ]);
    const [build = "", release = ""] = WORKFLOW.split("\n  release:\n");
    expect(build).toMatch(/permissions:\n {6}contents: read\n/);
    expect(build).not.toMatch(/contents: write|id-token|attestations/);
    expect(release).toMatch(/needs: build\n/);
    expect(release).toMatch(/permissions:\n {6}contents: write\n/);
    const order = [
      'git merge-base --is-ancestor "$TAG_SHA" origin/main',
      'test "$TAG" = "v$(node -p',
      "node packages/cli/scripts/smoke.ts",
      "sha256sum bardo-* > SHA256SUMS",
      "uses: actions/attest@",
      "gh release upload",
    ].map((s) => WORKFLOW.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("makes the tag's release the way publish-mcp.yml does, so either may make it first", () => {
    const make = [
      'gh release view "$GITHUB_REF_NAME" >/dev/null 2>&1 \\',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell parameter expansion in the workflow, not a template
      '|| gh release create "$GITHUB_REF_NAME" --verify-tag --draft --latest=false --title "Bardo ${GITHUB_REF_NAME#v}" --notes "See CHANGELOG.md." \\',
      '|| gh release view "$GITHUB_REF_NAME" >/dev/null',
    ];
    const MCP = read("../../../.github/workflows/publish-mcp.yml");
    // publish-mcp.yml can run for a tag by hand, so it names the tag as $TAG
    const named = make.map((s) => s.replaceAll("GITHUB_REF_NAME", "TAG"));
    for (const [yml, lines] of [
      [WORKFLOW, named],
      [MCP, named],
    ] as const) {
      const at = lines.map((s) => yml.indexOf(s));
      expect(at.every((i) => i >= 0)).toBe(true);
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(yml.indexOf("gh release upload")).toBeGreaterThan(at[2] ?? -1);
    }
  });

  it("works on the tag it was given, by push or by hand: its commit is checked out and named", () => {
    const code = WORKFLOW.replace(/#.*$/gm, "");
    expect(code).not.toMatch(/GITHUB_SHA|GITHUB_REF_NAME/);
    expect(
      code.match(
        /ref: refs\/tags\/\$\{\{ inputs\.tag \|\| github\.ref_name \}\}/g,
      ),
    ).toHaveLength(2);
    expect(
      code.match(/TAG_SHA=\$\(git rev-parse HEAD\)" >> "\$GITHUB_ENV"/g),
    ).toHaveLength(2);
    expect(
      code.match(/TAG: \$\{\{ inputs\.tag \|\| github\.ref_name \}\}/g),
    ).toHaveLength(2);
    // no expression in any script, one-line or a block: inputs reach scripts through env
    expect(runScripts(WORKFLOW).filter((r) => r.includes("${{"))).toHaveLength(
      1,
    );
    expect(runScripts(WORKFLOW).join("\n")).not.toMatch(/\$\{\{ *inputs/);
  });

  it("downloads the built programs into a folder no tracked file is in, so the attach step sees only them", () => {
    const path =
      /download-artifact@[^\n]*\n\s+with:\n(?:\s+#[^\n]*\n)*\s+path: ([^\n]+)\n/
        .exec(WORKFLOW)?.[1]
        ?.trim();
    expect(path).toBeTruthy();
    // the runner's temp folder is outside the checkout; any other path must hold nothing the repository tracks
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression in the workflow, not a template
    const outside = (path ?? "").startsWith("${{ runner.temp }}/");
    if (!outside) {
      const tracked = execFileSync("git", ["ls-files", "--", path ?? ""], {
        cwd: fileURLToPath(new URL("../../..", import.meta.url)),
        encoding: "utf8",
      });
      expect(tracked, `${path} holds tracked files`).toBe("");
    }
    expect(WORKFLOW).not.toMatch(/working-directory: assets/);
  });

  it("serialises a push of a tag and a run by hand for it: both name the same concurrency group", () => {
    // github.ref is refs/tags/<tag> on a push and refs/heads/main by hand, so it must not be the key
    expect(WORKFLOW).toContain(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression in the workflow, not a template
      "group: standalone-${{ inputs.tag || github.ref_name }}",
    );
  });

  it("names the tag's commit before the ci-ok gate runs, in every job that runs it, so a run by hand never asks about main's commit", () => {
    const MCP = read("../../../.github/workflows/publish-mcp.yml");
    let gated = 0;
    for (const yml of [WORKFLOW, MCP])
      for (const job of yml.split(/\n {2}(?=\w+:\n {4}name:)/).slice(1)) {
        const gate = job.indexOf("bash packages/cli/scripts/ci-passed.sh");
        if (gate < 0) continue;
        gated++;
        const named = job.indexOf(
          'TAG_SHA=$(git rev-parse HEAD)" >> "$GITHUB_ENV"',
        );
        expect(named, job.slice(0, 20)).toBeGreaterThan(0);
        expect(named).toBeLessThan(gate);
      }
    expect(gated).toBe(2);
  });

  it("pins every action to a commit SHA, the one CI uses where CI uses it", () => {
    for (const [action, ref] of pins(WORKFLOW)) {
      expect(ref, action).toMatch(/^[0-9a-f]{40}$/);
      expect(ref, action).toBe(pins(CI).get(action) ?? ref);
    }
    expect(pins(WORKFLOW).size).toBe(6);
  });
});
