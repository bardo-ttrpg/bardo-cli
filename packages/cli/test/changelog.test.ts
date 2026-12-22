import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fold, notesIn, SECTIONS } from "../scripts/changelog.ts";

const root = new URL("../../../", import.meta.url);
const CHANGELOG = readFileSync(new URL("CHANGELOG.md", root), "utf8");

/** The lines of the [Unreleased] block, by section. */
const unreleased = (text: string) => {
  const lines = text.split("\n");
  const start = lines.indexOf("## [Unreleased]");
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  const out = new Map<string, string[]>();
  let section = "";
  for (const line of lines.slice(start + 1, end)) {
    const h = /^### (\w+)$/.exec(line);
    if (h) section = h[1] ?? "";
    else if (line !== "") out.set(section, [...(out.get(section) ?? []), line]);
  }
  return out;
};

const count = (lines: readonly string[], line: string) =>
  lines.filter((l) => l === line).length;

const bullet = fc
  .string({ minLength: 1, maxLength: 40 })
  .filter((s) => !/[\r\n]/.test(s) && s.trim() === s)
  .map((s) => `- ${s}`);

const fragment = fc
  .array(
    fc.tuple(
      fc.constantFrom(...SECTIONS),
      fc.array(bullet, { minLength: 1, maxLength: 3 }),
    ),
    { minLength: 1, maxLength: 3 },
  )
  .map((parts) => ({
    name: "changes/generated.md",
    text: parts.map(([s, bs]) => `### ${s}\n\n${bs.join("\n")}\n`).join("\n"),
    parts,
  }));

describe("changelog fragments (pnpm changelog)", () => {
  it("leaves the changelog as it is when there is nothing to fold", () => {
    expect(fold(CHANGELOG, [])).toBe(CHANGELOG);
  });

  it("puts each fragment's lines under its own section, once, and keeps every line already there", () => {
    fc.assert(
      fc.property(
        fc.array(fragment, { maxLength: 4 }),
        fc.array(fragment, { maxLength: 2 }),
        (frags, more) => {
          const after = fold(CHANGELOG, frags);
          const before = unreleased(CHANGELOG);
          const now = unreleased(after);
          for (const s of new Set([...before.keys(), ...now.keys()])) {
            const added = frags.flatMap((f) =>
              f.parts.filter(([p]) => p === s).flatMap(([, bs]) => bs),
            );
            const had = before.get(s) ?? [];
            const has = now.get(s) ?? [];
            expect(has.length).toBe(had.length + added.length);
            for (const line of has)
              expect(count(has, line)).toBe(
                count(had, line) + count(added, line),
              );
          }
          // the text above [Unreleased] and the released versions below are untouched
          const head = CHANGELOG.slice(0, CHANGELOG.indexOf("## [Unreleased]"));
          const released = CHANGELOG.slice(CHANGELOG.indexOf("\n## [1."));
          expect(after.startsWith(head)).toBe(true);
          expect(after.endsWith(released)).toBe(true);
          // folding in two releases' worth of steps is folding them at once
          expect(fold(after, more)).toBe(fold(CHANGELOG, [...frags, ...more]));
        },
      ),
    );
  });

  it("orders the sections as Keep a Changelog does", () => {
    const after = fold(CHANGELOG, [
      { name: "changes/a.md", text: "### Security\n\n- s\n" },
      { name: "changes/b.md", text: "### Added\n\n- a\n" },
    ]);
    const order = [...unreleased(after).keys()];
    expect(order).toEqual(
      [...order].sort((x, y) => SECTIONS.indexOf(x) - SECTIONS.indexOf(y)),
    );
  });

  it("refuses a fragment it cannot place, naming the file", () => {
    for (const text of [
      "- a line before any section\n",
      "### Fixes\n\n- not a section name\n",
      "### Fixed\n\nprose that is not a bullet\n",
      "### Fixed\n",
      "### Fixed\n\n-x no space after the dash\n",
      "",
    ])
      expect(() => fold(CHANGELOG, [{ name: "changes/x.md", text }])).toThrow(
        /changes\/x\.md/,
      );
  });

  it("adds a note's line at the end of its section and changes nothing else, byte for byte", () => {
    const released = [
      "## [1.0.0] – 2026-01-01",
      "",
      "### Fixed",
      "",
      "- old",
      "",
    ];
    const note = [{ name: "changes/a.md", text: "### Fixed\n\n- new\n" }];
    // [Unreleased] with a Fixed section: the line goes at its end
    const open = [
      "# Changelog",
      "",
      "## [Unreleased]",
      "",
      "### Fixed",
      "",
      "- f1",
      "",
    ];
    expect(fold([...open, ...released].join("\n"), note)).toBe(
      [...open.slice(0, -1), "- new", "", ...released].join("\n"),
    );
    // just released, [Unreleased] empty: a Fixed section of its own, the release untouched
    const empty = ["# Changelog", "", "## [Unreleased]", ""];
    expect(fold([...empty, ...released].join("\n"), note)).toBe(
      [...empty, "### Fixed", "", "- new", "", ...released].join("\n"),
    );
  });

  it("orders known sections, keeps an unknown one after them, and spaces the block as Keep a Changelog does", () => {
    const before = [
      "# Changelog",
      "",
      "## [Unreleased]",
      "",
      "### Fixed",
      "",
      "- f1",
      "",
      "### Notes",
      "",
      "- n1",
      "",
      "### Added",
      "",
      "- a1",
      "",
      "## [1.0.0] – 2026-01-01",
      "",
      "- old",
      "",
    ].join("\n");
    const after = fold(before, [
      {
        name: "changes/b.md",
        text: "### Fixed\n\n- f2\n\n### Security\n\n- s1\n",
      },
    ]);
    expect(after).toBe(
      [
        "# Changelog",
        "",
        "## [Unreleased]",
        "",
        "### Added",
        "",
        "- a1",
        "",
        "### Fixed",
        "",
        "- f1",
        "- f2",
        "",
        "### Security",
        "",
        "- s1",
        "",
        "### Notes",
        "",
        "- n1",
        "",
        "## [1.0.0] – 2026-01-01",
        "",
        "- old",
        "",
      ].join("\n"),
    );
  });

  it("takes only notes directly in changes/, and refuses a folder or another kind of file there", () => {
    const root = mkdtempSync(join(tmpdir(), "bardo-changes-"));
    try {
      const dir = join(root, "changes");
      expect(notesIn(dir)).toEqual([]);
      mkdirSync(dir);
      writeFileSync(join(dir, "b.md"), "### Fixed\n\n- b\n");
      writeFileSync(join(dir, "a.md"), "### Fixed\n\n- a\n");
      expect(notesIn(dir).map((n) => n.name)).toEqual([
        "changes/a.md",
        "changes/b.md",
      ]);
      // a branch named claude/fix-x must write changes/claude-fix-x.md
      mkdirSync(join(dir, "claude"));
      writeFileSync(join(dir, "claude", "fix-x.md"), "### Fixed\n\n- c\n");
      expect(() => notesIn(dir)).toThrow(
        /changes\/claude.*claude-fix-x\.md|changes\/claude/,
      );
      rmSync(join(dir, "claude"), { recursive: true });
      writeFileSync(join(dir, "README.txt"), "x");
      expect(() => notesIn(dir)).toThrow(/changes\/README\.txt/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("folds every note waiting in changes/", () => {
    expect(() =>
      fold(CHANGELOG, notesIn(fileURLToPath(new URL("changes", root)))),
    ).not.toThrow();
  });
});
