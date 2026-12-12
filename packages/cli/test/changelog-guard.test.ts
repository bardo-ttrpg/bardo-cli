import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { changelogProblem } from "../scripts/changelog-guard.ts";
import { spawnBounded } from "./helpers.ts";

const SCRIPT = fileURLToPath(
  new URL("../scripts/changelog-guard.ts", import.meta.url),
);
const CI = readFileSync(
  new URL("../../../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);

const log = (
  unreleased: string[],
  released = "## [1.0.0] – 2026-01-01\n\n- old\n",
) =>
  `# Changelog\n\n## [Unreleased]\n\n${unreleased.join("\n")}\n\n${released}\n[Unreleased]: https://example.test/compare/v1.0.0...HEAD\n`;
const BASE = log(["### Fixed", "", "- a line"]);

describe("a pull request leaves CHANGELOG.md alone", () => {
  it("passes a change that does not touch [Unreleased]", () => {
    expect(changelogProblem(BASE, BASE, "")).toBeNull();
    expect(
      changelogProblem(BASE, BASE.replace("- old", "- older"), ""),
    ).toBeNull();
  });

  it("fails an added line, naming the change note", () => {
    const head = log(["### Fixed", "", "- a line", "- new"]);
    expect(changelogProblem(BASE, head, "")).toMatch(/changes\/<branch>\.md/);
    expect(changelogProblem(BASE, head, "no marker here")).not.toBeNull();
  });

  it("fails a line changed in place without the marker, and an empty reason", () => {
    const head = log(["### Fixed", "", "- a better line"]);
    expect(changelogProblem(BASE, head, "")).not.toBeNull();
    expect(
      changelogProblem(BASE, head, "CHANGELOG-CORRECTION: "),
    ).not.toBeNull();
  });

  it("passes a correction in place that names its reason, never one that adds a line", () => {
    const fixed = log(["### Fixed", "", "- a better line"]);
    const body =
      "Fixes it.\n\nCHANGELOG-CORRECTION: the line said 3, it is 4\n";
    expect(changelogProblem(BASE, fixed, body)).toBeNull();
    const more = log(["### Fixed", "", "- a better line", "- new"]);
    expect(changelogProblem(BASE, more, body)).toMatch(/adds none/);
  });

  it("passes the release's own change: [Unreleased] emptied, its notes under the new version", () => {
    const head = `# Changelog\n\n## [Unreleased]\n\n## [1.1.0] – 2026-02-01\n\n### Fixed\n\n- a line\n\n## [1.0.0] – 2026-01-01\n\n- old\n\n[Unreleased]: https://example.test/compare/v1.1.0...HEAD\n`;
    expect(changelogProblem(BASE, head, "")).toBeNull();
  });

  it("fails a section wiped without a release, though empty", () => {
    const head = `# Changelog\n\n## [Unreleased]\n\n## [1.0.0] – 2026-01-01\n\n- old\n`;
    expect(changelogProblem(BASE, head, "")).not.toBeNull();
    expect(
      changelogProblem(BASE, head, "CHANGELOG-CORRECTION: gone"),
    ).toBeNull();
  });

  it("accepts a marked edit or deletion, refuses a net-zero rewrite that moves a line", () => {
    const two = log(["### Fixed", "", "- one", "- two", "- three"]);
    const marked = "CHANGELOG-CORRECTION: wrong";
    expect(
      changelogProblem(
        two,
        log(["### Fixed", "", "- one", "- 2", "- three"]),
        marked,
      ),
    ).toBeNull();
    expect(
      changelogProblem(two, log(["### Fixed", "", "- one", "- three"]), marked),
    ).toBeNull();
    expect(
      changelogProblem(
        two,
        log(["### Fixed", "", "- one", "- three", "- new"]),
        marked,
      ),
    ).toMatch(/adds none/);
    expect(
      changelogProblem(
        two,
        log(["### Fixed", "", "- new", "- one", "- three"]),
        marked,
      ),
    ).toMatch(/adds none/);
  });

  it("is wired into ci.yml for pull requests, with the description as BODY", () => {
    expect(CI).toMatch(
      /if: github\.event_name == 'pull_request'\n\s+env:\n\s+BASE: .*\n\s+HEAD: .*\n\s+BODY: \$\{\{ github\.event\.pull_request\.body \}\}\n\s+run: node packages\/cli\/scripts\/changelog-guard\.ts/,
    );
  });

  it("the script fails on a planted line in a git history and passes the base", () => {
    const dir = mkdtempSync(join(tmpdir(), "bardo-cg-"));
    try {
      const git = (...a: string[]) =>
        execFileSync("git", a, { cwd: dir, encoding: "utf8" }).trim();
      git("init", "-q", "-b", "main");
      git("config", "user.email", "t@example.test");
      git("config", "user.name", "t");
      git("config", "commit.gpgsign", "false");
      writeFileSync(join(dir, "CHANGELOG.md"), BASE);
      git("add", ".");
      git("commit", "-qm", "base");
      const base = git("rev-parse", "HEAD");
      const run = (body: string) =>
        spawnBounded(process.execPath, [SCRIPT], {
          cwd: dir,
          env: {
            ...process.env,
            BASE: base,
            HEAD: git("rev-parse", "HEAD"),
            BODY: body,
          },
        });
      expect(run("").status).toBe(0);
      writeFileSync(
        join(dir, "CHANGELOG.md"),
        log(["### Fixed", "", "- a line", "- planted"]),
      );
      git("commit", "-qam", "plant");
      const planted = run("");
      expect(planted.status).toBe(1);
      expect(planted.stdout).toMatch(/changes\/<branch>\.md/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
