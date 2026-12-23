// Fails when a file's mutation score is below its floor in mutation-floors.json (the scores
// mutation.yml reached with --ignoreStatic: lens in run 49049011304 at 90c9dc3d; brief in run 49226069276 at 72101b8d; vet in run 49211966191 at 2cb594eb; boundary in run 49039728121 at 665fdfdc; store.ts
// :1-715 in run 49103626696 at 70e1c964, :716-1351 and :1352- in run 49135702625 at 1647c8e4. A store floor is the lower of
// those two runs' scores: a timed-out mutant counts as killed, and a loaded runner turns survivors into timeouts (store.ts:1-715
// scored 97.16 with 54 timeouts in the second run, 88.40 in the first; the old 94 for :1248- had 42 such timeouts); the rest in
// run 48956290706 at afc63d02. Run 49187920198 at 015a091c, on the cuts :1-716, :717-1414 and :1415-, reached 93.54,
// 91.21 and 89.64 (partyFiles 99.05): each above its floor, so the floors stand. store.ts was
// then split into the store*.ts files, whose floors are not measured yet. It runs
// after Stryker, one file or one line range of a file a job:
//   node scripts/mutation-floor.ts <source file>[:<first line>-<last line>] [reports/mutation/mutation.json]
// A range scores only the mutants that start on those lines, as Stryker's --mutate does. An entry
// with a null `reached` is not measured yet: it passes and prints the score to put in.
// The score is Stryker's own: killed and timed out mutants over those and the survivors and the ones
// no test covers. Mutants Stryker ignored (static ones) and ones that did not compile are left out.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type Floors = Record<string, { reached: number | null; floor: number }>;
type Report = {
  files: Record<
    string,
    { mutants: { status: string; location: { start: { line: number } } }[] }
  >;
};

export const FLOORS: Floors = JSON.parse(
  readFileSync(new URL("./mutation-floors.json", import.meta.url), "utf8"),
);

export const parseSpec = (spec: string) => {
  const [, file = spec, from, to] = /^(.*?)(?::(\d+)-(\d+))?$/.exec(spec) ?? [];
  return {
    file,
    range:
      from === undefined ? undefined : ([Number(from), Number(to)] as const),
  };
};

export const scoreOf = (report: Report, spec: string): number => {
  const { file, range } = parseSpec(spec);
  const all = report.files[file]?.mutants;
  if (all === undefined) throw new Error(`${file} is not in the report`);
  const mutants =
    range === undefined
      ? all
      : all.filter(
          (m) =>
            m.location.start.line >= range[0] &&
            m.location.start.line <= range[1],
        );
  const count = (...s: string[]) =>
    mutants.filter((m) => s.includes(m.status)).length;
  const caught = count("Killed", "Timeout");
  const scored = caught + count("Survived", "NoCoverage");
  if (scored === 0) throw new Error(`${spec} has no scored mutants`);
  return (caught / scored) * 100;
};

export const verdict = (report: Report, file: string, floors = FLOORS) => {
  const entry = floors[file];
  if (entry === undefined) throw new Error(`${file} has no floor`);
  const score = scoreOf(report, file);
  const pending = entry.reached === null;
  return {
    score,
    floor: entry.floor,
    pending,
    ok: pending || score >= entry.floor,
  };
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
  const { score, floor, ok, pending } = verdict(
    JSON.parse(readFileSync(path, "utf8")),
    file,
  );
  console.log(
    `${file}: ${score.toFixed(2)}% against a floor of ${floor}%: ${pending ? "NOT MEASURED YET: put this score in mutation-floors.json as reached, and its whole percent as the floor" : ok ? "ok" : "BELOW THE FLOOR"}`,
  );
  process.exit(ok ? 0 : 1);
}
