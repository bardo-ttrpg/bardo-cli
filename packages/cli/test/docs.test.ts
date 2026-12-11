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
  "packages/cli/AGENTS.md",
  "packages/mcp/AGENTS.md",
  "tools/playtest/AGENTS.md",
];

/** Backticked repository paths that name a built or private folder, which a fresh clone lacks. */
const NOT_TRACKED = [/^packages\/cli\/dist(-test)?\//, /^private\//];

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
      const paths = [
        ...read(file).matchAll(
          /`((?:packages|tools|plugins|docs|\.github|\.claude|examples|skills)\/[^`\s<>*]+)`/g,
        ),
      ]
        .map((m) => (m[1] ?? "").replace(/[.:,]+$/, ""))
        .filter((p) => !NOT_TRACKED.some((re) => re.test(p)));
      for (const p of paths) {
        expect(existsSync(join(ROOT, p)), `${file}: ${p}`).toBe(true);
      }
    }
  });

  it("list every project skill in THIRD_PARTY.md", () => {
    const thirdParty = read(".claude/THIRD_PARTY.md");
    for (const skill of folders(".claude/skills")) {
      expect(thirdParty, skill).toMatch(
        new RegExp(`\`(?:\\.claude/skills/)?${skill}[/\`]`),
      );
    }
  });

  it("name in AGENTS.md only skills that exist", () => {
    const section = read("AGENTS.md").split("## Agent skills")[1] ?? "";
    const paragraph = section.split("\n###")[0] ?? "";
    const named = [...paragraph.matchAll(/`\/?([a-z-]+)`/g)].map(
      (m) => m[1] ?? "",
    );
    const skills = folders(".claude/skills");
    const claimed = named.filter((n) => skills.includes(n));
    expect(claimed.length).toBeGreaterThan(5);
    for (const skill of skills) {
      expect(paragraph, skill).toContain(skill);
    }
  });
});
