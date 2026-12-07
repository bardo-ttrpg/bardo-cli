// Folds the change notes waiting in changes/ into CHANGELOG.md's [Unreleased] block, then removes
// them: the first step of a release (CONTRIBUTING.md). A pull request writes its note as a file of
// its own, changes/<branch>.md, so parallel pull requests never conflict on CHANGELOG.md.
// pnpm changelog

import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";

/** Keep a Changelog's sections, in its order. */
export const SECTIONS = [
  "Added",
  "Changed",
  "Deprecated",
  "Removed",
  "Fixed",
  "Security",
];

export interface Fragment {
  /** Its path, for the error that names it. */
  readonly name: string;
  readonly text: string;
}

const HEADING = /^### (\w+)$/;

/** A fragment's lines by section: `### Section` headings, each followed by `- ` lines. */
const parse = (f: Fragment) => {
  const out = new Map<string, string[]>();
  let section: string[] | null = null;
  for (const line of f.text.replace(/\r\n/g, "\n").split("\n")) {
    if (line.trim() === "") continue;
    const name = HEADING.exec(line)?.[1];
    if (name !== undefined) {
      if (!SECTIONS.includes(name))
        throw new Error(
          `${f.name}: "### ${name}" is not a section (${SECTIONS.join(", ")}).`,
        );
      section = out.get(name) ?? [];
      out.set(name, section);
    } else if (section !== null && line.startsWith("- ")) section.push(line);
    else
      throw new Error(
        `${f.name}: each line is a "### Section" heading or a "- " line under one, not: ${line}`,
      );
  }
  if (out.size === 0 || [...out.values()].some((lines) => lines.length === 0))
    throw new Error(`${f.name}: a section with no "- " line under it.`);
  return out;
};

/** The changelog with every fragment's lines at the end of their section of [Unreleased]. */
export const fold = (changelog: string, fragments: readonly Fragment[]) => {
  if (fragments.length === 0) return changelog;
  const lines = changelog.split("\n");
  const start = lines.indexOf("## [Unreleased]");
  if (start < 0) throw new Error('CHANGELOG.md has no "## [Unreleased]".');
  const next = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  const end = next < 0 ? lines.length : next;
  const sections = new Map<string, string[]>();
  let section: string[] | null = null;
  for (const line of lines.slice(start + 1, end)) {
    const name = HEADING.exec(line)?.[1];
    if (name !== undefined) {
      section = sections.get(name) ?? [];
      sections.set(name, section);
    } else if (line.trim() !== "") {
      if (section === null)
        throw new Error(
          `CHANGELOG.md: [Unreleased] has a line before any section: ${line}`,
        );
      section.push(line);
    }
  }
  for (const f of fragments)
    for (const [name, added] of parse(f))
      sections.set(name, [...(sections.get(name) ?? []), ...added]);
  const order = [
    ...SECTIONS,
    ...[...sections.keys()].filter((s) => !SECTIONS.includes(s)),
  ];
  const block = ["## [Unreleased]", ""];
  for (const name of order) {
    const kept = sections.get(name) ?? [];
    if (kept.length > 0) block.push(`### ${name}`, "", ...kept, "");
  }
  return [...lines.slice(0, start), ...block, ...lines.slice(end)].join("\n");
};

if (process.argv[1] === import.meta.filename) {
  const root = new URL("../../../", import.meta.url);
  const dir = new URL("changes/", root);
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((n) => n.endsWith(".md"))
        .sort()
    : [];
  const file = new URL("CHANGELOG.md", root);
  writeFileSync(
    file,
    fold(
      readFileSync(file, "utf8"),
      names.map((n) => ({
        name: `changes/${n}`,
        text: readFileSync(new URL(n, dir), "utf8"),
      })),
    ),
  );
  for (const n of names) rmSync(new URL(n, dir));
  console.log(`Folded ${names.length} change notes into CHANGELOG.md.`);
}
