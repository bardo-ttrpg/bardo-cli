import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  cut,
  problems,
  setVersion,
  VERSION_FILES,
} from "../scripts/release.ts";

const root = new URL("../../../", import.meta.url);
const text = (p: string) => readFileSync(new URL(p, root), "utf8");
const version = fc
  .tuple(fc.nat(99), fc.nat(99), fc.nat(99))
  .map((v) => v.join("."));

const LINKS = (v: string) =>
  `[Unreleased]: https://github.com/bardo-ttrpg/bardo-cli/compare/v${v}...HEAD\n[${v}]: https://github.com/bardo-ttrpg/bardo-cli/releases/tag/v${v}`;
const CHANGELOG = `# Changelog

## [Unreleased]

### Fixed

- A fix.

## [1.1.0] – 2026-12-03

### Added

- Old.

[Unreleased]: https://github.com/bardo-ttrpg/bardo-cli/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/bardo-ttrpg/bardo-cli/releases/tag/v1.1.0
`;

describe("pnpm release: the eight version fields", () => {
  it("names every file that holds one, and sets every field to the new version", () => {
    expect(VERSION_FILES.reduce((n, [, fields]) => n + fields, 0)).toBe(8);
    fc.assert(
      fc.property(version, (v) => {
        for (const [name, fields] of VERSION_FILES) {
          const out = setVersion(name, text(name), fields, v);
          expect(JSON.parse(out).version, name).toBe(v);
          if (name.endsWith("server.json"))
            expect(JSON.parse(out).packages[0].version).toBe(v);
          expect(out.split("\n").length).toBe(text(name).split("\n").length);
        }
      }),
      { numRuns: 20 },
    );
  });

  it("refuses a version that is not x.y.z, and a file with another number of fields", () => {
    expect(() =>
      setVersion("a", '{\n  "version": "1.0.0"\n}', 1, "v2"),
    ).toThrow(/not a version/);
    expect(() =>
      setVersion("a", '{\n  "version": "1.0.0"\n}', 2, "2.0.0"),
    ).toThrow(/expected 2 version fields, found 1/);
  });
});

describe("the release check", () => {
  it("passes what the cut makes, for any version", () => {
    fc.assert(
      fc.property(version, (v) => {
        fc.pre(v !== "1.1.0");
        const done = cut(CHANGELOG, v, "2027-01-02");
        expect(problems(done, v, [])).toEqual([]);
        expect(done).toContain(
          `## [Unreleased]\n\n## [${v}] – 2027-01-02\n\n### Fixed`,
        );
        expect(done).toContain("[1.1.0]: ");
      }),
    );
  });

  it("fails each thing a release lacks", () => {
    const done = cut(CHANGELOG, "1.2.0", "2027-01-02");
    expect(problems(CHANGELOG, "1.2.0", [])).toHaveLength(3);
    expect(
      problems(
        done.replace("## [1.2.0] – 2027-01-02", "## [1.2.0]"),
        "1.2.0",
        [],
      ),
    ).toEqual([expect.stringContaining("heading")]);
    expect(
      problems(done.replace(/^\[1\.2\.0\]: .*$/m, ""), "1.2.0", []),
    ).toEqual([expect.stringContaining('"[1.2.0]:" link')]);
    expect(
      problems(
        done.replace(/compare\/v1\.2\.0/, "compare/v1.1.0"),
        "1.2.0",
        [],
      ),
    ).toEqual([expect.stringContaining("Unreleased")]);
    expect(
      problems(done.replace("## [1.2.0] –", "## [1x2x0] –"), "1.2.0", []),
    ).toEqual([expect.stringContaining("heading")]);
    expect(problems(done, "1.2.0", ["changes/a.md"])).toEqual([
      expect.stringContaining("changes/ still holds 1"),
    ]);
    expect(problems(LINKS("1.2.0"), "1.2.0", [])).toEqual([
      expect.stringContaining("heading"),
    ]);
  });

  it("refuses to cut a version twice", () => {
    expect(() => cut(CHANGELOG, "1.1.0", "2027-01-02")).toThrow(/already/);
  });
});
