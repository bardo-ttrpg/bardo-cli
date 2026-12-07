// Folds the change notes waiting in changes/ into CHANGELOG.md's [Unreleased] block, then removes
// them: the first step of a release (CONTRIBUTING.md). A pull request writes its note as a file of
// its own, changes/<branch>.md with any / in the branch's name made a -, so parallel pull requests
// never conflict on CHANGELOG.md.
// pnpm changelog

import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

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

/**
 * The notes waiting in `dir`, by name. A note is a .md file directly in it: a folder (a branch's
 * name with a /) or another file there is refused, never skipped, so no note goes unread.
 */
export const notesIn = (dir: string): Fragment[] => {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  for (const e of entries)
    if (!e.isFile() || !e.name.endsWith(".md"))
      throw new Error(
        `changes/${e.name}: a note is a .md file directly in changes/, changes/<branch>.md with any / in the branch's name made a - (changes/claude-fix-x.md for claude/fix-x).`,
      );
  return entries.map((e) => ({
    name: `changes/${e.name}`,
    text: readFileSync(join(dir, e.name), "utf8"),
  }));
};

/** The real path of the script node was started with; null when there is none to resolve. */
const started = () => {
  try {
    return realpathSync(process.argv[1] ?? "");
  } catch {
    return null;
  }
};

// run directly, also through a link (import.meta.filename is the real path)
if (started() === import.meta.filename) {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const dir = join(root, "changes");
  const notes = notesIn(dir);
  const file = join(root, "CHANGELOG.md");
  writeFileSync(file, fold(readFileSync(file, "utf8"), notes));
  for (const n of notes) rmSync(join(root, n.name));
  console.log(
    `Folded ${notes.length} change ${notes.length === 1 ? "note" : "notes"} into CHANGELOG.md.`,
  );
}
