// How the MCP server is released: one version with the CLI, on the CLI's tag, by a workflow of its
// own that holds no secret and only the permissions each job needs.
import { execFileSync } from "node:child_process";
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
  it("runs on a pushed version tag or by hand for an existing one, holds no secret, and gives each job only what it needs", () => {
    expect(WORKFLOW).toMatch(
      /on:\n {2}push:\n {4}tags: \["v\*"\]\n {2}workflow_dispatch:\n {4}inputs:\n {6}tag:\n(?: {8}.+\n)*? {8}required: true\n/,
    );
    expect(WORKFLOW).not.toMatch(/pull_request|branches:/);
    expect(WORKFLOW).toMatch(/^permissions: \{\}\n/m);
    expect(WORKFLOW).not.toMatch(/secrets\.|NPM_TOKEN|NODE_AUTH_TOKEN/);
    const jobs = WORKFLOW.split(/\n {2}(?=\w+:\n {4}name:)/).slice(1);
    expect(jobs.map((j) => j.slice(0, j.indexOf(":")))).toEqual([
      "npm",
      "mcpb",
      "archives",
      "latest",
    ]);
    expect(jobs[0]).toMatch(
      /permissions:\n {6}contents: read\n {6}id-token: write\n/,
    );
    // id-token and attestations only sign bardo.mcpb's build provenance
    expect(jobs[1]).toMatch(
      /permissions:\n {6}contents: write\n {6}actions: read\n {6}id-token: write\n {6}attestations: write\n/,
    );
    for (const job of jobs.slice(2)) {
      expect(job).toMatch(/permissions:\n {6}contents: write\n/);
      expect(job).not.toMatch(/id-token/);
    }
  });
  it("makes the release the latest only after npm, bardo.mcpb and every standalone archive exist, and makes it no earlier", () => {
    const latest = WORKFLOW.slice(WORKFLOW.indexOf("\n  archives:"));
    expect(latest).toMatch(/needs: \[npm, mcpb\]\n/);
    expect(latest).toMatch(/\n {2}latest:\n[\s\S]*?needs: \[archives\]\n/);
    expect(latest).toContain("SHA256SUMS");
    expect(latest).toContain("bardo.mcpb");
    expect(latest).toContain(
      "linux-x64|linux-arm64|darwin-arm64|darwin-x64|win32-x64",
    );
    expect(latest).toContain('gh release edit "$TAG" --draft=false --latest');
    // an asset still uploading has a name already, and publishing then cannot be repaired
    expect(latest).toContain(
      `--jq '.assets[]|select(.state=="uploaded").name'`,
    );
    expect(latest.indexOf("grep -cE")).toBeLessThan(latest.indexOf("--latest"));
    expect(latest.slice(0, latest.indexOf("\n  latest:"))).toMatch(
      /\n {10}exit 1\n/,
    );
    // a release made before then is never the latest, in either workflow that makes one
    const STANDALONE = read(".github/workflows/standalone.yml");
    for (const w of [WORKFLOW, STANDALONE]) {
      const creates = w.match(/gh release create [^\n]*/g) ?? [];
      expect(creates).toHaveLength(1);
      expect(creates[0]).toContain("--draft");
      expect(creates[0]).toContain("--latest=false");
      expect(creates[0]).not.toMatch(/--latest(?!=false)/);
    }
    expect(STANDALONE).not.toMatch(/--latest\b(?!=false)/);
  });
  it("publishes the draft only in that last job, and one job at a time makes it", () => {
    // immutable releases: nothing can be added once published, and two jobs could each make a draft
    const STANDALONE = read(".github/workflows/standalone.yml");
    expect(STANDALONE).not.toContain("--draft=false");
    expect(WORKFLOW.match(/--draft=false/g)).toHaveLength(1);
    const group =
      /\n {4}concurrency:\n {6}group: release-\$\{\{ inputs\.tag \|\| github\.ref_name \}\}\n {6}cancel-in-progress: false\n/;
    for (const job of [
      STANDALONE.slice(STANDALONE.indexOf("\n  release:")),
      WORKFLOW.slice(
        WORKFLOW.indexOf("\n  mcpb:"),
        WORKFLOW.indexOf("\n  archives:"),
      ),
    ]) {
      expect(job).toMatch(group);
      expect(job.indexOf("uses: actions/attest@")).toBeGreaterThan(0);
      expect(job.indexOf("uses: actions/attest@")).toBeLessThan(
        job.indexOf("gh release upload"),
      );
    }
  });
  it("publishes under the lock the uploads take, and waits for them outside it", () => {
    const job = (from: string, to?: string) =>
      WORKFLOW.slice(
        WORKFLOW.indexOf(`\n  ${from}:`),
        to === undefined ? undefined : WORKFLOW.indexOf(`\n  ${to}:`),
      );
    expect(job("latest")).toContain(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression in the workflow, not a template
      "group: release-${{ inputs.tag || github.ref_name }}",
    );
    expect(job("archives", "latest")).not.toContain("concurrency:");
  });
  it("queues every pending run: a second tag never cancels the one waiting", () => {
    for (const f of ["publish-mcp", "publish", "standalone"]) {
      const yml = read(`.github/workflows/${f}.yml`);
      const locks = yml.match(/cancel-in-progress: false\n/g) ?? [];
      expect(locks.length, f).toBeGreaterThan(0);
      expect(
        yml.match(/cancel-in-progress: false\n +queue: max\n/g),
        f,
      ).toHaveLength(locks.length);
    }
  });
  it.skipIf(process.platform === "win32").each([
    ["v1.1.5", "v1.2.0", "false"],
    ["v1.10.0", "v1.9.0", "true"],
    ["v1.2.0", "v1.2.0", "true"],
    ["v1.0.0", "", "true"],
  ])("publishing %s when the latest is '%s': --latest=%s", (tag, now, want) => {
    const latest = WORKFLOW.slice(WORKFLOW.indexOf("\n  latest:"));
    const script = runScripts(latest)[0]?.replace(/^\|\n/, "") ?? "";
    // a gh that answers what the script asks, and prints the edit it is given
    const gh = `gh() {
      case "$1 $2" in
        "release view") printf 'bardo-linux-x64.x\\nbardo-linux-arm64.x\\nbardo-darwin-arm64.x\\nbardo-darwin-x64.x\\nbardo-win32-x64.x\\nSHA256SUMS\\nbardo.mcpb\\n' ;;
        "release list") echo "$NOW" ;;
        "release edit") echo "$*" ;;
      esac
    }`;
    const out = execFileSync("bash", ["-ec", `${gh}\n${script}`], {
      encoding: "utf8",
      env: { ...process.env, TAG: tag, NOW: now },
    });
    expect(out).toBe(`release edit ${tag} --draft=false --latest=${want}\n`);
  });
  it("skips the MCP Registry when it already lists the version, and passes if a lost reply hid a publish", () => {
    const step = WORKFLOW.slice(
      WORKFLOW.indexOf("      - name: Publish to the MCP Registry"),
      WORKFLOW.indexOf("\n  mcpb:"),
    );
    expect(step).toContain(
      "registry.modelcontextprotocol.io/v0.1/servers/$name/versions/$v",
    );
    expect(step.indexOf("if listed; then")).toBeGreaterThan(0);
    expect(step.indexOf("if listed; then")).toBeLessThan(
      step.indexOf("./mcp-publisher login"),
    );
    expect(step).toMatch(/\n {10}done\n {10}listed\n/);
  });
  it("checks the tag and the server before it publishes, and verifies the publisher it downloads", () => {
    const order = [
      'git merge-base --is-ancestor "$TAG_SHA" origin/main',
      'test "$TAG" = "v$(node -p \'require("./packages/mcp/package.json").version\')"',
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
      'git merge-base --is-ancestor "$TAG_SHA" origin/main',
      'test "$TAG" = "v$(node -p \'require("./packages/mcp/package.json").version\')"',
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
        /permissions:\n {6}contents: write\n {6}actions: read\n {6}id-token: write\n {6}attestations: write\n/,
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
    // every use, not one per action: a second, unpinned one must not hide behind the first
    const used = [...WORKFLOW.matchAll(/uses: ([\w./-]+)@(\S+)/g)];
    expect(new Set(used.map((m) => m[1])).size).toBe(4);
    for (const [, action = "", ref] of used) {
      expect(ref, action).toMatch(/^[0-9a-f]{40}$/);
      // CI attests nothing: standalone.yml holds the other pin of attest
      const same =
        action === "actions/attest"
          ? pins(read(".github/workflows/standalone.yml"))
          : pins(CI);
      expect(ref, action).toBe(same.get(action));
    }
  });
  it("works on the tag it was given, by push or by hand: its commit is checked out and named, never GITHUB_SHA or GITHUB_REF_NAME", () => {
    const code = WORKFLOW.replace(/#.*$/gm, "");
    expect(code).not.toMatch(/GITHUB_SHA|GITHUB_REF_NAME/);
    expect(code).not.toMatch(/\$\{\{ *github\.(sha|ref) *\}\}/);
    const jobs = WORKFLOW.split(/\n {2}(?=\w+:\n {4}name:)/).slice(1);
    for (const job of jobs)
      expect(job).toMatch(
        /\n {4}env:\n {6}TAG: \$\{\{ inputs\.tag \|\| github\.ref_name \}\}\n/,
      );
    for (const job of jobs.slice(0, 2)) {
      // only a tag is checked out, never a branch of the same name
      expect(job).toMatch(
        /ref: refs\/tags\/\$\{\{ inputs\.tag \|\| github\.ref_name \}\}\n/,
      );
      expect(job.indexOf("ref: refs/tags/")).toBeLessThan(
        job.indexOf('TAG_SHA=$(git rev-parse HEAD)" >> "$GITHUB_ENV"'),
      );
      expect(job.indexOf('TAG_SHA=$(git rev-parse HEAD)"')).toBeLessThan(
        job.indexOf('git merge-base --is-ancestor "$TAG_SHA"'),
      );
    }
    // the tag input reaches a script only through env
    expect(WORKFLOW.match(/\$\{\{ *inputs\.tag/g)).toHaveLength(8);
    // no expression in any script, one-line or a block
    expect(runScripts(WORKFLOW).filter((r) => r.includes("${{"))).toEqual([]);
  });
  it("publishes to npm only a version npm lacks", () => {
    const npm = WORKFLOW.slice(0, WORKFLOW.indexOf("\n  mcpb:"));
    const step = npm.slice(npm.indexOf("      - name: Publish (npm"));
    const script = step.slice(
      0,
      step.indexOf("\n      - name: Publish to the MCP"),
    );
    expect(script).toContain('pnpm view "@bardo-ttrpg/mcp@$v" version');
    expect(script).toMatch(
      /; then\n\s+echo [^\n]*already on npm"\n\s+else\n(?:[^\n]*\n){0,6}? +pnpm publish --access public --no-git-checks --tag "\$tag"\n\s+fi/,
    );
  });
  it("publishes a release candidate as next, never as latest", () => {
    expect(WORKFLOW).toContain('case "$v" in *-*) tag=next ;; esac');
  });
  it("waits for npm to serve the exact version before the MCP Registry is asked, fails if it never does, then retries the publish", () => {
    const npm = WORKFLOW.slice(0, WORKFLOW.indexOf("\n  mcpb:"));
    const step = npm.slice(
      npm.indexOf("      - name: Publish to the MCP Registry"),
    );
    const wait = step.indexOf('pnpm view "@bardo-ttrpg/mcp@$v" version');
    expect(wait).toBeGreaterThan(step.indexOf("sha256sum -c -"));
    expect(wait).toBeLessThan(step.indexOf("./mcp-publisher login"));
    const polls = Number(/seq 1 (\d+)/.exec(step)?.[1]);
    const pause = Number(/sleep (\d+)/.exec(step)?.[1]);
    expect(polls * pause).toBeGreaterThanOrEqual(15 * 60);
    expect(step).toMatch(/test "\$i" -lt 30 \|\| \{[^\n]*exit 1/);
    const tries =
      /for i in \$\(seq 1 (\d+)\); do\n\s+\.\/mcp-publisher login github-oidc && \.\/mcp-publisher publish && exit 0\n\s+sleep (\d+)\n\s+done\n\s+listed/.exec(
        step,
      );
    expect(Number(tries?.[1])).toBeGreaterThanOrEqual(10);
    expect(Number(tries?.[2])).toBeGreaterThanOrEqual(60);
    // the job's time holds the CLI wait, the server wait and every retry, with room for the build
    const minutes = Number(/timeout-minutes: (\d+)/.exec(npm)?.[1]);
    expect(minutes).toBeGreaterThanOrEqual(60 + 15 + Number(tries?.[1]) + 10);
  });
});
