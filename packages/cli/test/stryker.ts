// Stryker runs the tests in a sandbox (.stryker-tmp) whose sources it has rewritten and whose
// builds it did not copy.
export const underStryker =
  process.env.STRYKER_MUTATOR_WORKER !== undefined ||
  import.meta.url.includes(".stryker-tmp");
