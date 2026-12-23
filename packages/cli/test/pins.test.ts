// AGENTS.md: use pnpm only, pin dependencies exactly. savePrefix in pnpm-workspace.yaml makes
// `pnpm add` write an exact version; the root preinstall script makes `npm install` fail; this
// reads what is left: a range in any package.json or in the overrides, or a lockfile of another
// package manager.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { spawnBounded } from "./helpers.ts";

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

/** The one non-version form allowed: a workspace package, which pnpm links and publishes as its version. */
const ALLOWED_FORM = /^workspace:/;
/** Forms that name no fixed version: refused, as they let a different build in without a diff. */
const REFUSED_FORM = /^(?:catalog:|npm:|link:|file:|git[+:]|github:|https?:)/;

/** The entries (`file: name@spec`) that are neither an exact version nor `workspace:`, with why. */
export const unpinned = (
  file: string,
  deps: Record<string, string> | undefined,
) =>
  Object.entries(deps ?? {})
    .filter(([, v]) => !(EXACT.test(v) || ALLOWED_FORM.test(v)))
    .map(
      ([name, v]) =>
        `${file}: ${name}@${v} is ${REFUSED_FORM.test(v) ? "a catalog, alias, link, file or git spec: pin the version in this file" : "not an exact version"}`,
    );

/** The `name: spec` entries of the top-level `overrides:` block, quotes removed. */
export const overridesOf = (yaml: string): Record<string, string> => {
  const block = /^overrides:\n((?: {2}.+\n)+)/m.exec(yaml)?.[1] ?? "";
  const unquote = (t: string) => t.trim().replace(/^(["'])(.*)\1$/, "$2");
  return Object.fromEntries(
    block
      .split("\n")
      .filter((l) => l.trim() !== "" && !l.trim().startsWith("#"))
      .map((l) => {
        const at = l.lastIndexOf(": ");
        return [unquote(l.slice(0, at)), unquote(l.slice(at + 2))];
      }),
  );
};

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

  it("refuses a planted range or a spec that names no fixed version", () => {
    const bad = unpinned("package.json", {
      a: "^1.2.3",
      b: "~1.2.3",
      c: "latest",
      d: "1.2.3",
      e: "workspace:*",
      f: "2.0.0-rc.1",
      g: "catalog:",
      h: "npm:other@1.0.0",
      i: "link:../x",
      j: "file:../x",
      k: "git+https://example.test/x.git",
    });
    expect(bad.map((m) => m.split(" ")[1])).toEqual([
      "a@^1.2.3",
      "b@~1.2.3",
      "c@latest",
      "g@catalog:",
      "h@npm:other@1.0.0",
      "i@link:../x",
      "j@file:../x",
      "k@git+https://example.test/x.git",
    ]);
    expect(bad[3]).toMatch(/catalog, alias, link, file or git spec/);
  });

  it("reads quoted overrides", () => {
    expect(
      overridesOf(
        'overrides:\n  "a": "1.0.0"\n  b: \'2.0.0\'\n  c: ^3.0.0\nx: y\n',
      ),
    ).toEqual({ a: "1.0.0", b: "2.0.0", c: "^3.0.0" });
  });

  it("every dependency is an exact version: pin it, no ^ or ~ (pnpm add --save-exact)", () => {
    const bad = manifests.flatMap((f) => {
      const json = JSON.parse(read(f));
      return [
        ...FIELDS.flatMap((k) => unpinned(f, json[k])),
        ...unpinned(f, json.overrides),
        ...unpinned(f, json.pnpm?.overrides),
      ];
    });
    expect(bad).toEqual([]);
  });

  it("every override in pnpm-workspace.yaml is an exact version", () => {
    const overrides = overridesOf(read("pnpm-workspace.yaml"));
    expect(Object.keys(overrides).length).toBeGreaterThan(0);
    expect(unpinned("pnpm-workspace.yaml", overrides)).toEqual([]);
  });

  it("pnpm refuses a version published with weaker proof of origin than before", () => {
    expect(read("pnpm-workspace.yaml")).toMatch(/^trustPolicy: no-downgrade$/m);
  });

  it("pnpm add saves exact versions", () => {
    expect(read("pnpm-workspace.yaml")).toMatch(/^savePrefix: ""$/m);
  });

  it("the root preinstall refuses npm and yarn and lets pnpm through", () => {
    const script: string = JSON.parse(read("package.json")).scripts.preinstall;
    // Windows names in the environment ignore case: drop pnpm's own entry, whatever its case, or it can win over the one set here
    const inherited = Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => key.toLowerCase() !== "npm_config_user_agent",
      ),
    );
    const run = (agent: string) =>
      spawnBounded("sh", ["-c", script], {
        env: { ...inherited, npm_config_user_agent: agent },
      }).status;
    expect(run("npm/10.9.0 node/v22.0.0 linux x64")).toBe(1);
    expect(run("yarn/1.22.0 npm/? node/v22.0.0 linux x64")).toBe(1);
    expect(run("pnpm/11.29.1 npm/? node/v22.0.0 linux x64")).toBe(0);
  });

  it("no lockfile of npm or yarn is tracked: use pnpm", () => {
    expect(
      tracked.filter((f) =>
        /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock)$/.test(f),
      ),
    ).toEqual([]);
  });
});
