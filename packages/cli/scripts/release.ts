// The version half of a release (CONTRIBUTING.md), and the check Publish runs before it publishes.
// pnpm release <x.y.z>   sets the eight version fields, folds changes/ into CHANGELOG.md, and cuts
//                        the [x.y.z] section with today's date and its links. Tagging and pushing
//                        stay with the owner.
// pnpm release --check   fails unless the version in packages/cli/package.json is released in
//                        CHANGELOG.md, with nothing left in changes/.

import { readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fold, notesIn } from "./changelog.ts";

/** Every file that names the version, with how many version fields it holds. */
export const VERSION_FILES = [
  ["packages/cli/package.json", 1],
  ["plugin.json", 1],
  ["plugins/bardo/.claude-plugin/plugin.json", 1],
  ["gemini-extension.json", 1],
  ["packages/mcp/package.json", 1],
  ["packages/mcp/server.json", 2],
  ["packages/mcp/mcpb/manifest.json", 1],
] as const;

const SEMVER = /^\d+\.\d+\.\d+$/;
const REPO = "https://github.com/bardo-ttrpg/bardo-cli";
const FIELD = /^( *"version": ")[^"]*(",?)$/gm;

/** A JSON file's text with its version fields set, formatting untouched. */
export const setVersion = (
  name: string,
  text: string,
  fields: number,
  version: string,
) => {
  if (!SEMVER.test(version))
    throw new Error(`${version} is not a version like 1.2.3.`);
  const found = [...text.matchAll(FIELD)].length;
  if (found !== fields)
    throw new Error(
      `${name}: expected ${fields} version fields, found ${found}.`,
    );
  return text.replace(FIELD, `$1${version}$2`);
};

/** The changelog with [Unreleased]'s notes moved under a new `## [version] – date` heading. */
export const cut = (changelog: string, version: string, date: string) => {
  const lines = changelog.split("\n");
  const at = lines.indexOf("## [Unreleased]");
  if (at < 0) throw new Error('CHANGELOG.md has no "## [Unreleased]".');
  if (lines.some((l) => l.startsWith(`## [${version}]`)))
    throw new Error(`CHANGELOG.md already has a section for ${version}.`);
  const out = [
    ...lines.slice(0, at + 1),
    "",
    `## [${version}] – ${date}`,
    ...lines.slice(at + 1),
  ];
  const unreleased = out.findIndex((l) => l.startsWith("[Unreleased]: "));
  if (unreleased < 0)
    throw new Error('CHANGELOG.md has no "[Unreleased]:" link.');
  out[unreleased] = `[Unreleased]: ${REPO}/compare/v${version}...HEAD`;
  out.splice(
    unreleased + 1,
    0,
    `[${version}]: ${REPO}/releases/tag/v${version}`,
  );
  return out.join("\n");
};

/** What stops `version` from being released, one line each; empty when nothing does. */
export const problems = (
  changelog: string,
  version: string,
  notes: readonly string[],
) => {
  const lines = changelog.split("\n");
  const out: string[] = [];
  if (
    !lines.some((l) =>
      new RegExp(
        `^## \\[${version.replaceAll(".", "\\.")}\\] – \\d{4}-\\d{2}-\\d{2}$`,
      ).test(l),
    )
  )
    out.push(`CHANGELOG.md has no "## [${version}] – YYYY-MM-DD" heading.`);
  if (!lines.includes(`[${version}]: ${REPO}/releases/tag/v${version}`))
    out.push(`CHANGELOG.md has no "[${version}]:" link to its release.`);
  if (!lines.includes(`[Unreleased]: ${REPO}/compare/v${version}...HEAD`))
    out.push(
      `CHANGELOG.md's "[Unreleased]:" link does not compare from v${version}.`,
    );
  if (notes.length > 0)
    out.push(
      `changes/ still holds ${notes.length} note(s): run pnpm changelog. ${notes.join(", ")}`,
    );
  return out;
};

const started = () => {
  try {
    return realpathSync(process.argv[1] ?? "");
  } catch {
    return null;
  }
};

if (started() === import.meta.filename) {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const file = (p: string) => join(root, p);
  const arg = process.argv[2] ?? "";
  const changelog = readFileSync(file("CHANGELOG.md"), "utf8");
  if (arg === "--check") {
    const version = (
      JSON.parse(readFileSync(file("packages/cli/package.json"), "utf8")) as {
        version: string;
      }
    ).version;
    const found = problems(
      changelog,
      version,
      notesIn(file("changes")).map((n) => n.name),
    );
    for (const p of found) console.error(p);
    if (found.length > 0) process.exit(1);
    console.log(`CHANGELOG.md is ready for ${version}.`);
  } else {
    const updates = VERSION_FILES.map(([name, fields]) => [
      name,
      setVersion(name, readFileSync(file(name), "utf8"), fields, arg),
    ]);
    const notes = notesIn(file("changes"));
    const date = new Date().toISOString().slice(0, 10);
    const cutLog = cut(fold(changelog, notes), arg, date);
    for (const [name, text] of updates)
      writeFileSync(file(name ?? ""), text ?? "");
    writeFileSync(file("CHANGELOG.md"), cutLog);
    for (const n of notes) rmSync(file(n.name));
    console.log(
      `Set the version in ${VERSION_FILES.length} files to ${arg}, folded ${notes.length} notes, cut [${arg}] (${date}).`,
    );
  }
}
