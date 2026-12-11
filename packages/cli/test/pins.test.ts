// AGENTS.md: use pnpm only, pin dependencies exactly. savePrefix in pnpm-workspace.yaml makes
// `pnpm add` write an exact version; the root preinstall script makes `npm install` fail; this
// reads what is left: a range in any package.json or in the overrides, or a lockfile of another
// package manager.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, ROOT), "utf8");
const tracked = execFileSync("git", ["ls-files"], {
  cwd: ROOT,
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean);

const EXACT = /^\d+\.\d+\.\d+(-[\w.]+)?$/;
const FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

/** The dependency entries (`file: name@range`) that are neither an exact version nor `workspace:`. */
export const unpinned = (
  file: string,
  deps: Record<string, string> | undefined,
) =>
  Object.entries(deps ?? {})
    .filter(([, v]) => !(EXACT.test(v) || v.startsWith("workspace:")))
    .map(([name, v]) => `${file}: ${name}@${v}`);

const manifests = tracked.filter((f) => /(^|\/)package\.json$/.test(f));

describe("exact pins and pnpm only", () => {
  it("finds the five workspace manifests", () => {
    expect(manifests).toEqual(
      expect.arrayContaining([
        "package.json",
        "packages/cli/package.json",
        "packages/core/package.json",
        "packages/mcp/package.json",
        "tools/playtest/package.json",
      ]),
    );
  });

  it("refuses a planted range", () => {
    expect(
      unpinned("package.json", {
        a: "^1.2.3",
        b: "~1.2.3",
        c: "latest",
        d: "1.2.3",
        e: "workspace:*",
        f: "2.0.0-rc.1",
      }),
    ).toEqual([
      "package.json: a@^1.2.3",
      "package.json: b@~1.2.3",
      "package.json: c@latest",
    ]);
  });

  it("every dependency is an exact version: pin it, no ^ or ~ (pnpm add --save-exact)", () => {
    const bad = manifests.flatMap((f) => {
      const json = JSON.parse(read(f));
      return FIELDS.flatMap((k) => unpinned(f, json[k]));
    });
    expect(bad).toEqual([]);
  });

  it("every override in pnpm-workspace.yaml is an exact version", () => {
    const block = /^overrides:\n((?: {2}.+\n)+)/m.exec(
      read("pnpm-workspace.yaml"),
    )?.[1];
    const entries = (block ?? "")
      .split("\n")
      .filter(Boolean)
      .map((l) => l.trim().split(": "));
    expect(entries.length).toBeGreaterThan(0);
    expect(
      entries.filter(([, v]) => !EXACT.test(v ?? "")).map(([k]) => k),
    ).toEqual([]);
  });

  it("pnpm add saves exact versions", () => {
    expect(read("pnpm-workspace.yaml")).toMatch(/^savePrefix: ""$/m);
  });

  it("npm and yarn refuse the install, and no lockfile of theirs is tracked: use pnpm", () => {
    expect(JSON.parse(read("package.json")).scripts.preinstall).toMatch(
      /npm_config_user_agent/,
    );
    expect(
      tracked.filter((f) =>
        /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock)$/.test(f),
      ),
    ).toEqual([]);
  });
});
