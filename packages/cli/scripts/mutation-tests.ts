export interface TestOverrides {
  readonly globalSetup?: string[];
  readonly include?: string[];
}

/**
 * What a mutation job changes in the base vitest `test` config: nothing outside a job; in one, no
 * globalSetup (the build and tallies belong to a full run) and, for a cli file, only the test files
 * listed for it. A cli file with no list is an error: it would run every process test.
 */
export function mutationOverrides(
  file: string | undefined,
  tests: Record<string, string[]>,
): TestOverrides {
  if (file === undefined) return {};
  const include = tests[file];
  if (include === undefined && file.startsWith("packages/cli/"))
    throw new Error(
      `BARDO_MUTATION_FILE ${file} has no entry in packages/cli/scripts/mutation-tests.json`,
    );
  return { globalSetup: [], ...(include === undefined ? {} : { include }) };
}
