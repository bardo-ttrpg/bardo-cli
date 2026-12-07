import { existsSync, readdirSync, readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fold, SECTIONS } from "../scripts/changelog.ts";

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
      "",
    ])
      expect(() => fold(CHANGELOG, [{ name: "changes/x.md", text }])).toThrow(
        /changes\/x\.md/,
      );
  });

  it("folds every fragment waiting in changes/", () => {
    const dir = new URL("changes/", root);
    const names = existsSync(dir)
      ? readdirSync(dir).filter((n) => n.endsWith(".md"))
      : [];
    expect(() =>
      fold(
        CHANGELOG,
        names.map((n) => ({
          name: `changes/${n}`,
          text: readFileSync(new URL(n, dir), "utf8"),
        })),
      ),
    ).not.toThrow();
  });
});
