import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const folders = (rel: string) =>
  readdirSync(join(ROOT, rel), { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== "node_modules")
    .map((d) => d.name);

const INSTRUCTION_FILES = [
  "AGENTS.md",
  "CONTRIBUTING.md",
  "packages/core/AGENTS.md",
  "packages/agents/AGENTS.md",
  "packages/cli/AGENTS.md",
  "packages/mcp/AGENTS.md",
  "tools/playtest/AGENTS.md",
];

/** Every tracked file: a path in the docs may be relative to the package it is in. */
let trackedFiles: string[] | undefined;
const tracked = () => {
  trackedFiles ??= execFileSync("git", ["ls-files"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 1 << 26,
  })
    .split("\n")
    .filter((f) => f !== "");
  return trackedFiles;
};

/** The tracked folders of .claude/skills: a local, untracked one does not count. */
const skills = () => [
  ...new Set(
    tracked()
      .filter((f) => f.startsWith(".claude/skills/"))
      .map((f) => f.split("/")[2] ?? ""),
  ),
];

/** Backticked repository paths that name a built or private folder, which a fresh clone lacks. */
const NOT_TRACKED = [
  /^(packages\/cli\/)?dist(-test)?\//,
  /^private\//,
  /^coverage\//,
  /^\.bardo\//,
  // empty between releases: `pnpm release` folds every note in and removes it, and git keeps no
  // empty folder (release.ts refuses any file there that is not a note, so it cannot hold one)
  /^changes\/$/,
];

describe("the instruction files", () => {
  it("name every folder of packages/, tools/ and plugins/ in the Layout of AGENTS.md", () => {
    const layout = read("AGENTS.md").split("\n## ")[1] ?? "";
    for (const group of ["packages", "tools", "plugins"]) {
      for (const name of folders(group)) {
        expect(layout, `${group}/${name}`).toContain(`\`${group}/${name}\``);
      }
    }
  });

  it("name only paths that exist", () => {
    for (const file of INSTRUCTION_FILES) {
      const paths = [...read(file).matchAll(/`([^`\s<>*{}:]+)`/g)]
        .map((m) => (m[1] ?? "").replace(/[.,]+$/, ""))
        .filter((p) => p.includes("/") && /(\/|\.[a-z0-9]+)$/.test(p))
        .filter(
          (p) => !p.startsWith("..") && !NOT_TRACKED.some((re) => re.test(p)),
        );
      const missing = paths.filter(
        (p) =>
          !existsSync(join(ROOT, p)) &&
          !tracked().some((f) => f.startsWith(p) || f.includes(`/${p}`)),
      );
      expect(missing, file).toEqual([]);
    }
  });

  it("list every project skill in THIRD_PARTY.md", () => {
    const thirdParty = read(".claude/THIRD_PARTY.md");
    for (const skill of skills()) {
      expect(thirdParty, skill).toMatch(
        new RegExp(`\`(?:\\.claude/skills/)?${skill}[/\`]`),
      );
    }
  });

  it("name in AGENTS.md exactly the skills that are tracked, apart from the shared plugin's", () => {
    const section = read("AGENTS.md").split("## Agent skills")[1] ?? "";
    const own =
      (section.split("\n###")[0] ?? "")
        .split("\n\n")
        .find((p) =>
          p.startsWith("Only the skills no other repository needs"),
        ) ?? "";
    const named = new Set(
      [...own.matchAll(/`\/?([a-z-]+)`/g)].map((m) => m[1]),
    );
    expect([...named].sort()).toEqual(skills().sort());
  });
});
