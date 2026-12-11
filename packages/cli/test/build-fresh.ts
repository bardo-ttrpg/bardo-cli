// Vitest's global setup for the process tests, which run the built bins, not the sources. It
// fails a run whose selected test files need a build that is missing or older than the sources,
// naming `pnpm build`, so a targeted run never reports on stale or absent code. Test files that
// need no build (core's) do not trigger it.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The newest modification time (ms) of any file under the given files and folders. */
export const newestMtime = (paths: readonly string[]): number => {
  let newest = 0;
  const visit = (path: string) => {
    if (!existsSync(path)) return;
    const stat = statSync(path);
    if (stat.isDirectory()) {
      for (const name of readdirSync(path)) {
        if (name !== "node_modules") visit(join(path, name));
      }
    } else newest = Math.max(newest, stat.mtimeMs);
  };
  for (const path of paths) visit(path);
  return newest;
};

/** Why a build cannot be trusted (it is missing, or a source is newer), or undefined. */
export const buildProblem = (
  output: string,
  sources: readonly string[],
): string | undefined => {
  if (!existsSync(output))
    return `${output} is missing: run \`pnpm build\` first.`;
  if (newestMtime(sources) > statSync(output).mtimeMs)
    return `${output} is older than the sources: run \`pnpm build\` first.`;
  return undefined;
};

const CORE = [join(ROOT, "packages/core/src")];
const CLI = [
  ...CORE,
  join(ROOT, "packages/cli/src"),
  join(ROOT, "packages/cli/tsdown.config.ts"),
  join(ROOT, "packages/cli/scripts"),
];
const MCP = [
  ...CLI,
  join(ROOT, "packages/mcp/src"),
  join(ROOT, "packages/mcp/tsdown.config.ts"),
];

const TEST_BUNDLE = join(ROOT, "packages/cli/dist-test/bardo.mjs");
const CLI_BUNDLE = join(ROOT, "packages/cli/dist/bardo.mjs");
const MCP_BUNDLE = join(ROOT, "packages/mcp/dist/bardo-mcp.mjs");

/** The builds a test file runs, with the sources each was made from. */
export const buildsFor = (file: string) => {
  const posix = file.replaceAll(sep, "/");
  const under = (dir: string) => posix.includes(`/${dir}/`);
  if (under("packages/cli/test"))
    return [{ output: TEST_BUNDLE, sources: CLI }];
  if (under("tools/playtest/test"))
    return [{ output: CLI_BUNDLE, sources: CLI }];
  if (under("packages/mcp/test"))
    return [
      { output: CLI_BUNDLE, sources: CLI },
      { output: MCP_BUNDLE, sources: MCP },
    ];
  return [];
};

/** The problems of every build the given test files need, each once. */
export const problemsFor = (files: readonly string[]): string[] => {
  const builds = new Map<string, readonly string[]>();
  for (const file of files)
    for (const { output, sources } of buildsFor(file))
      builds.set(output, sources);
  const problems: string[] = [];
  for (const [output, sources] of builds) {
    const problem = buildProblem(output, sources);
    if (problem) problems.push(problem);
  }
  return problems;
};

// Stryker runs the tests in a sandbox whose sources it has rewritten and whose builds it did not
// copy; the tests there fall back to the sources.
const underStryker = (): boolean =>
  process.env.STRYKER_MUTATOR_WORKER !== undefined ||
  ROOT.includes(".stryker-tmp");

export default (project: {
  vitest: { state: { getPaths: () => string[] } };
}) => {
  if (underStryker()) return;
  const problems = problemsFor(project.vitest.state.getPaths());
  if (problems.length > 0) throw new Error(problems.join("\n"));
};
