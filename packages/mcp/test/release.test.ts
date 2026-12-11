// How the MCP server is released: one version with the CLI, on the CLI's tag, by a workflow of its
// own that holds no secret and only the permissions each job needs.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) =>
  readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );
const json = (p: string) => JSON.parse(read(p));
const WORKFLOW = read(".github/workflows/publish-mcp.yml");
const CI = read(".github/workflows/ci.yml");
const pins = (yml: string) =>
  new Map(
    [...yml.matchAll(/uses: ([\w./-]+)@(\S+)/g)].map((m) => [m[1], m[2]]),
  );

describe("the MCP server's release", () => {
  it("is the CLI's version, in every file that names one, and runs the CLI of its own release", () => {
    const pkg = json("packages/mcp/package.json");
    const server = json("packages/mcp/server.json");
    expect(pkg.version).toBe(json("packages/cli/package.json").version);
    expect(server.version).toBe(pkg.version);
    expect(server.packages[0]).toMatchObject({
      registryType: "npm",
      identifier: pkg.name,
      version: pkg.version,
    });
    expect(json("packages/mcp/mcpb/manifest.json").version).toBe(pkg.version);
    // the registry ties a server.json to its npm package by mcpName
    expect(pkg.mcpName).toBe(server.name);
    expect(server.description.length).toBeLessThanOrEqual(100);
    // directories and npm show these word for word: one opening, as the GitHub organisation's line
    for (const d of [
      server.description,
      pkg.description,
      json("packages/cli/package.json").description,
    ])
      expect(d).toMatch(/^Free and Open Source \(MIT\) local /);
    expect(pkg.description).toBe(server.description);
    // pnpm publish writes the exact version for workspace:*
    expect(pkg.dependencies).toEqual({ "@bardo-ttrpg/cli": "workspace:*" });
  });
  it("runs only on a pushed version tag, holds no secret, and gives each job only what it needs", () => {
    expect(WORKFLOW).toMatch(/on:\n {2}push:\n {4}tags: \["v\*"\]\n/);
    expect(WORKFLOW).not.toMatch(/pull_request|workflow_dispatch|branches:/);
    expect(WORKFLOW).toMatch(/^permissions: \{\}\n/m);
    expect(WORKFLOW).not.toMatch(/secrets\.|NPM_TOKEN|NODE_AUTH_TOKEN/);
    const jobs = WORKFLOW.split(/\n {2}(?=\w+:\n {4}name:)/).slice(1);
    expect(jobs.map((j) => j.slice(0, j.indexOf(":")))).toEqual([
      "npm",
      "mcpb",
      "latest",
    ]);
    expect(jobs[0]).toMatch(
      /permissions:\n {6}contents: read\n {6}id-token: write\n/,
    );
    expect(jobs[1]).toMatch(/permissions:\n {6}contents: write\n/);
    expect(jobs[1]).not.toMatch(/id-token/);
    expect(jobs[2]).toMatch(/permissions:\n {6}contents: write\n/);
    expect(jobs[2]).not.toMatch(/id-token/);
  });
  it("makes the release the latest only after npm, bardo.mcpb and every standalone archive exist, and makes it no earlier", () => {
    const latest = WORKFLOW.slice(WORKFLOW.indexOf("\n  latest:"));
    expect(latest).toMatch(/needs: \[npm, mcpb\]\n/);
    expect(latest).toContain("SHA256SUMS");
    expect(latest).toContain("bardo.mcpb");
    expect(latest).toContain(
      "linux-x64|linux-arm64|darwin-arm64|darwin-x64|win32-x64",
    );
    expect(latest).toContain('gh release edit "$GITHUB_REF_NAME" --latest');
    expect(latest.indexOf("grep -cE")).toBeLessThan(latest.indexOf("--latest"));
    expect(latest).toMatch(/\n {10}exit 1\n$/);
    // a release made before then is never the latest, in either workflow that makes one
    const STANDALONE = read(".github/workflows/standalone.yml");
    for (const w of [WORKFLOW, STANDALONE]) {
      const creates = w.match(/gh release create [^\n]*/g) ?? [];
      expect(creates).toHaveLength(1);
      expect(creates[0]).toContain("--latest=false");
      expect(creates[0]).not.toMatch(/--latest(?!=false)/);
    }
    expect(STANDALONE).not.toMatch(/--latest\b(?!=false)/);
  });
  it("checks the tag and the server before it publishes, and verifies the publisher it downloads", () => {
    const order = [
      'git merge-base --is-ancestor "$GITHUB_SHA" origin/main',
      'test "$GITHUB_REF_NAME" = "v$(node -p \'require("./packages/mcp/package.json").version\')"',
      "pnpm exec vitest run packages/mcp",
      'pnpm view "@bardo-ttrpg/cli@$v" version',
      "pnpm publish --access public --no-git-checks",
      "sha256sum -c -",
      "./mcp-publisher login github-oidc",
    ].map((s) => WORKFLOW.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(WORKFLOW).toMatch(/MCP_PUBLISHER_SHA256: [0-9a-f]{64}\n/);
    expect(WORKFLOW).not.toMatch(/\|\| *true|continue-on-error/);
  });
  it("publishes the server only once the CLI it depends on is on npm, and fails if it never is", () => {
    const npm = WORKFLOW.slice(0, WORKFLOW.indexOf("\n  mcpb:"));
    const wait = npm.slice(npm.indexOf("The CLI of this version is on npm"));
    expect(wait).toMatch(/^[^\n]*\n {8}run: \|\n/);
    const script = wait.slice(0, wait.indexOf("\n      - "));
    expect(script).toMatch(/&& exit 0\n/);
    expect(script).toMatch(/\n {10}exit 1$/);
  });
  it("attaches bardo.mcpb only for a tag on main that names the server's version", () => {
    const mcpb = WORKFLOW.slice(WORKFLOW.indexOf("\n  mcpb:"));
    const order = [
      "fetch-depth: 0",
      'git merge-base --is-ancestor "$GITHUB_SHA" origin/main',
      'test "$GITHUB_REF_NAME" = "v$(node -p \'require("./packages/mcp/package.json").version\')"',
      "pnpm --filter @bardo-ttrpg/mcp run pack:mcpb",
      "gh release upload",
    ].map((s) => mcpb.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it("attaches nothing to a release, in either workflow, before ci-ok passed on the tagged commit", () => {
    const STANDALONE = read(".github/workflows/standalone.yml");
    const gate = "bash packages/cli/scripts/ci-passed.sh";
    const release = STANDALONE.slice(STANDALONE.indexOf("\n  release:"));
    const mcpb = WORKFLOW.slice(
      WORKFLOW.indexOf("\n  mcpb:"),
      WORKFLOW.indexOf("\n  latest:"),
    );
    for (const job of [release, mcpb]) {
      expect(job).toMatch(
        /permissions:\n {6}contents: write\n {6}checks: read\n/,
      );
      expect(job.indexOf(gate)).toBeGreaterThan(0);
      expect(job.indexOf(gate)).toBeLessThan(job.indexOf("gh release"));
    }
  });
  it("waits for the CLI on npm longer than Publish waits for CI, with room for its build", () => {
    const wait = Number(
      /seq 1 (\d+)/.exec(read("packages/cli/scripts/ci-passed.sh"))?.[1],
    );
    const npm = WORKFLOW.slice(0, WORKFLOW.indexOf("\n  mcpb:"));
    const here = Number(
      /seq 1 (\d+)/.exec(npm.slice(npm.indexOf("is on npm")))?.[1],
    );
    expect(here).toBeGreaterThanOrEqual(wait + 15);
  });
  it("pins every action to the commit SHA CI uses", () => {
    const used = pins(WORKFLOW);
    expect(used.size).toBe(3);
    for (const [action, ref] of used) {
      expect(ref, action).toMatch(/^[0-9a-f]{40}$/);
      expect(ref, action).toBe(pins(CI).get(action));
    }
  });
});
