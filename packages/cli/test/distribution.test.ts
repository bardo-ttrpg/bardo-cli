// The manifests that let each agent install the bardo-gm skill and its task skills from this repository
// (docs/distribution.md): they agree with each other and with the CLI's version.
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  agentsGuide,
  INSTALL_COMMAND,
  INSTALL_POINTER,
  skillGuide,
} from "../src/templates/guide.ts";
import { skills } from "../src/templates/skills.ts";

const ROOT = new URL("../../../", import.meta.url);
const json = (p: string) =>
  JSON.parse(readFileSync(new URL(p, ROOT), "utf8")) as Record<string, unknown>;
const VERSION = json("packages/cli/package.json").version;
// The Claude directory validates the folder it is given, and refuses scripts, lockfiles, a
// CLAUDE.md and the like from an unverified org: the plugin lives in a folder of its own.
const PLUGIN = "plugins/bardo";
const files = (dir: URL, base = ""): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
      : [`${base}${e.name}`],
  );

describe("the Claude directory plugin folder", () => {
  const dir = new URL(`${PLUGIN}/`, ROOT);
  it("holds only the files the directory takes from an unverified org", () => {
    expect(files(dir).sort()).toEqual([
      ".claude-plugin/icon.png",
      ".claude-plugin/plugin.json",
      "LICENSE",
      "README.md",
      "skills/bardo-gm/SKILL.md",
      "skills/new-game/SKILL.md",
    ]);
    for (const f of files(dir).filter((f) => /\.(md|json)$|^LICENSE$/.test(f)))
      expect(readFileSync(new URL(f, dir), "utf8"), f).not.toMatch(/^#!/);
  });
  it("meets the directory's limits: file types and count and size, no links, no .. paths, a README and a licence", () => {
    const all = files(dir);
    expect(all.length).toBeLessThanOrEqual(512);
    for (const f of all) {
      const info = lstatSync(new URL(f, dir));
      expect(info.isSymbolicLink(), f).toBe(false);
      expect(info.size, f).toBeLessThan(256 * 1024);
      expect(f.split("/"), f).not.toContain("..");
      expect(f, f).toMatch(
        /\.(md|json|png|jpe?g|gif|webp|svg|txt|woff2?|ttf|otf)$|^LICENSE$/,
      );
      if (/\.(md|json)$|^LICENSE$/.test(f))
        expect(readFileSync(new URL(f, dir), "utf8"), f).not.toMatch(
          /\.\.\/|^version https:\/\/git-lfs/m,
        );
    }
    expect(existsSync(new URL(".gitmodules", ROOT))).toBe(false);
    const readme = readFileSync(new URL("README.md", dir), "utf8");
    expect(readme.split(/\s+/).filter(Boolean).length).toBeGreaterThanOrEqual(
      40,
    );
    expect(readFileSync(new URL("LICENSE", dir), "utf8")).toMatch(/MIT/);
  });
  it("has the frozen entry skill, the root's own but for the install step and the router", () => {
    const own = readFileSync(new URL("skills/bardo-gm/SKILL.md", dir), "utf8");
    expect(own).toBe(skillGuide(INSTALL_POINTER));
    const root = readFileSync(
      new URL("skills/bardo-gm/SKILL.md", ROOT),
      "utf8",
    );
    expect(root).toContain(INSTALL_COMMAND);
    expect(root).toBe(skills()[0]?.text);
    for (const f of [
      "skills/bardo-gm/SKILL.md",
      "skills/new-game/SKILL.md",
      ".claude-plugin/plugin.json",
      "README.md",
    ])
      expect(readFileSync(new URL(f, dir), "utf8"), f).not.toMatch(
        /(?:npm i|pnpm add|npm install|npx|pnpx)\b.*@bardo-ttrpg|curl .*\|/,
      );
  });
  it("ships /bardo:new-game: a skill the player runs, that installs Bardo after asking and starts the campaign", () => {
    const text = readFileSync(new URL("skills/new-game/SKILL.md", dir), "utf8");
    const [, front = "", body = ""] =
      /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
    expect(front).toMatch(/^name: new-game$/m);
    expect(front).toMatch(/^description: .{20,}$/m);
    expect(front).toMatch(/^disable-model-invocation: true$/m);
    // the directory takes no pre-approved tools from an unverified organization:
    // the player allows each command, and the skill tells them how
    expect(front).not.toMatch(/allowed-tools/i);
    expect(body).toMatch(/choose Allow if they agree/);
    // the installers by URL, with start.md for how to run them: no fetch-and-run words
    expect(body).toContain("https://bardo.gg/start.md");
    expect(body).not.toMatch(/\b(?:curl|irm|iex|wget)\b|\| *sh\b/);
    expect(body).toContain("bardo --version");
    expect(body).toContain("https://bardo.gg/install.sh");
    expect(body).toContain("https://bardo.gg/install.ps1");
    // the name goes in single quotes, so $(...), backticks and " in it run nothing
    expect(body).toContain("bardo init <slug> --name '<name>'");
    expect(body).toContain("’");
    expect(body).not.toContain('--name "');
    // an installed Bardo skips the install, to the question about the name
    const skip = /If it prints a version, go to step (\d+)\./.exec(body)?.[1];
    expect(body).toMatch(
      new RegExp(
        `^${skip}\\. Ask the player one question: what is the campaign called`,
        "m",
      ),
    );
    expect(body).toMatch(/^2\. Install Bardo/m);
    // this session never loaded the campaign's own guide: read it whole, with the hard rules
    expect(body).toMatch(/`bardo guide`/);
    expect(body).not.toContain("--without-hard-rules");
    expect(body).toMatch(/cd into the new folder/);
    expect(body).toMatch(/Next time, open Claude Code in <full path>/);
    expect(body).toMatch(/choose Allow/);
    for (const line of text.split("\n")) expect(line.length).toBeLessThan(300);
    expect(body).toContain("$ARGUMENTS");
    expect(body).toContain("bardo setup");
    expect(body).toMatch(/Wait for their yes/);
    expect(body).not.toMatch(/\|\s*(?:sh|iex)\b/);
  });
  it("keeps every line of every skill under 300 characters", () => {
    for (const f of [
      new URL("skills/bardo-gm/SKILL.md", dir),
      new URL("skills/new-game/SKILL.md", dir),
      ...skills().map((k) => new URL(`skills/${k.name}/SKILL.md`, ROOT)),
    ])
      for (const line of readFileSync(f, "utf8").split("\n"))
        expect(line.length, line.slice(0, 60)).toBeLessThan(300);
  });
  it('shows an agent no `bardo init --name "` to fill in: the name goes in single quotes', () => {
    for (const text of [
      agentsGuide("X", []),
      ...skills().map((k) => k.text),
      skillGuide(INSTALL_POINTER),
      readFileSync(new URL("skills/new-game/SKILL.md", dir), "utf8"),
      readFileSync(new URL("examples/test-campaign/AGENTS.md", ROOT), "utf8"),
    ])
      expect(text).not.toMatch(/bardo init [^\n]*--name "/);
  });
  it("shows the icon and the licence unchanged", () => {
    expect(
      readFileSync(new URL(".claude-plugin/icon.png", dir)).equals(
        readFileSync(new URL("assets/icon.png", ROOT)),
      ),
    ).toBe(true);
    expect(readFileSync(new URL("LICENSE", dir), "utf8")).toBe(
      readFileSync(new URL("LICENSE", ROOT), "utf8"),
    );
  });
  it("lists the privacy policy and support URLs the directory form asks for", () => {
    expect(json(`${PLUGIN}/.claude-plugin/plugin.json`)).toMatchObject({
      privacyPolicyUrl: "https://bardo.gg/privacy",
      supportUrl: "https://github.com/bardo-ttrpg/bardo-cli/issues",
    });
  });
  it("has a plugin.json of Claude Code's fields only, at the CLI's version", () => {
    const plugin = json(`${PLUGIN}/.claude-plugin/plugin.json`);
    for (const k of Object.keys(plugin))
      expect([
        "name",
        "description",
        "version",
        "author",
        "homepage",
        "privacyPolicyUrl",
        "supportUrl",
        "repository",
        "license",
        "keywords",
      ]).toContain(k);
    expect(plugin).toMatchObject({
      name: "bardo",
      version: VERSION,
      license: "MIT",
    });
    // the directory's name check reads "Bardo" as close to "bard": the author is the org's name
    expect(plugin.author).toMatchObject({ name: "Bardo TTRPG" });
    expect(existsSync(new URL(".claude-plugin/plugin.json", ROOT))).toBe(false);
  });
});

describe("the agent plugin manifests", () => {
  it("Agent Plugins plugin.json (Codex, Copilot, Cursor, Antigravity) keeps to its schema and the CLI's version", () => {
    const plugin = json("plugin.json");
    expect(plugin.$schema).toBe(
      "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    );
    // the schema allows these keys and no others
    for (const k of Object.keys(plugin))
      expect([
        "$schema",
        "name",
        "version",
        "description",
        "author",
        "homepage",
        "repository",
        "license",
        "keywords",
        "extensions",
      ]).toContain(k);
    expect(plugin.name).toBe("bardo");
    expect(plugin.version).toBe(VERSION);
    expect(plugin.license).toBe("MIT");
  });
  it("the plugin root, this repository, holds the entry skill and each task skill every manifest installs", () => {
    for (const { name } of skills())
      expect(existsSync(new URL(`skills/${name}/SKILL.md`, ROOT)), name).toBe(
        true,
      );
    for (const p of [".claude-plugin/marketplace.json"]) {
      const m = json(p) as { plugins: { name: string; source: unknown }[] };
      expect(m.plugins).toEqual([
        expect.objectContaining({ name: "bardo", source: "./plugins/bardo" }),
      ]);
    }
    const codex = json(".agents/plugins/marketplace.json") as {
      name: string;
      plugins: Record<string, unknown>[];
    };
    expect(codex.name).toBe(json(".claude-plugin/marketplace.json").name);
    expect(codex.plugins).toEqual([
      {
        name: "bardo",
        source: { source: "local", path: "./" },
        policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
        category: "Games",
      },
    ]);
  });
  it("Claude Code's plugin keeps the CLI's version, and every manifest shows the same icon", () => {
    expect(json(`${PLUGIN}/.claude-plugin/plugin.json`).version).toBe(VERSION);
    expect(existsSync(new URL("assets/icon.png", ROOT))).toBe(true);
    expect(json("plugin.json")).toMatchObject({
      extensions: {
        "com.openai": { interface: { logo: "./assets/icon.png" } },
      },
    });
  });
  it("Copilot reads the same marketplace as Claude Code", () => {
    expect(json(".github/plugin/marketplace.json")).toEqual(
      json(".claude-plugin/marketplace.json"),
    );
  });
  it("the Gemini CLI extension keeps the CLI's version and loads no context into every session", () => {
    const gemini = json("gemini-extension.json");
    expect(gemini).toMatchObject({ name: "bardo", version: VERSION });
    // an extension's GEMINI.md (or contextFileName) loads into every Gemini session, campaign
    // or not: the guide belongs only in a campaign, so the root has none
    expect(gemini).not.toHaveProperty("contextFileName");
    expect(existsSync(new URL("GEMINI.md", ROOT))).toBe(false);
  });
  // directories such as Serverdex quote the README's opening: a version there goes stale at the
  // next release
  it("the README names no version of Bardo, so it cannot go stale", () => {
    const readme = readFileSync(new URL("README.md", ROOT), "utf8");
    expect(readme).not.toMatch(/\bversion \d+\.\d+/i);
    // the version alone, not inside another number ("Claude Code 2.1.275" holds "2.1.2")
    expect(readme).not.toMatch(
      new RegExp(
        `(?<![\\d.])${String(VERSION).replaceAll(".", "\\.")}(?!\\.?\\d)`,
      ),
    );
  });
  it("the README gives the install line for each marketplace agent, and docs/agents.md the rest", () => {
    const readme = readFileSync(new URL("README.md", ROOT), "utf8");
    for (const line of [
      "/plugin install bardo --marketplace bardo-ttrpg/bardo-cli",
      "codex plugin marketplace add bardo-ttrpg/bardo-cli",
      "copilot plugin marketplace add bardo-ttrpg/bardo-cli",
      "npx skills add bardo-ttrpg/bardo-cli --skill 'bardo-*'",
    ])
      expect(readme).toContain(line);
    const agents = readFileSync(new URL("docs/agents.md", ROOT), "utf8");
    for (const line of [
      "gemini extensions install https://github.com/bardo-ttrpg/bardo-cli",
      "agy plugin install https://github.com/bardo-ttrpg/bardo-cli",
      "npx skills add bardo-ttrpg/bardo-cli --skill 'bardo-*'",
    ])
      expect(agents).toContain(line);
  });
});
