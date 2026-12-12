// Fails when a file's mutation score is below its floor in mutation-floors.json (the scores
// mutation.yml reached in its run 48904274960, with --ignoreStatic). mutation.yml runs it after
// Stryker, one file a job:
//   node scripts/mutation-floor.ts <source file> [reports/mutation/mutation.json]
// The score is Stryker's own: killed and timed out mutants over those and the survivors and the ones
// no test covers. Mutants Stryker ignored (static ones) and ones that did not compile are left out.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type Floors = Record<string, { reached: number | null; floor: number }>;
type Report = {
  files: Record<string, { mutants: { status: string }[] }>;
};

export const FLOORS: Floors = JSON.parse(
  readFileSync(new URL("./mutation-floors.json", import.meta.url), "utf8"),
);

export const scoreOf = (report: Report, file: string): number => {
  const mutants = report.files[file]?.mutants;
  if (mutants === undefined) throw new Error(`${file} is not in the report`);
  const count = (...s: string[]) =>
    mutants.filter((m) => s.includes(m.status)).length;
  const caught = count("Killed", "Timeout");
  const scored = caught + count("Survived", "NoCoverage");
  if (scored === 0) throw new Error(`${file} has no scored mutants`);
  return (caught / scored) * 100;
};

export const verdict = (report: Report, file: string, floors = FLOORS) => {
  const entry = floors[file];
  if (entry === undefined) throw new Error(`${file} has no floor`);
  const score = scoreOf(report, file);
  return { score, floor: entry.floor, ok: score >= entry.floor };
};

if (
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const [file, path = "reports/mutation/mutation.json"] = process.argv.slice(2);
  if (file === undefined) throw new Error("usage: mutation-floor.ts <file>");
  if (!existsSync(path)) {
    console.log(`${file}: no report at ${path}: Stryker did not finish`);
    process.exit(1);
  }
  const { score, floor, ok } = verdict(
    JSON.parse(readFileSync(path, "utf8")),
    file,
  );
  console.log(
    `${file}: ${score.toFixed(2)}% against a floor of ${floor}%: ${ok ? "ok" : "BELOW THE FLOOR"}`,
  );
  process.exit(ok ? 0 : 1);
}
