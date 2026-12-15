// An exit whose target place does not exist can be removed with a command, and a refusal names
// the id that is really missing (issue #281).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const exitsOf = (dir: string, id: string) =>
  readFileSync(join(dir, "places", `${id}.md`), "utf8");
const campaign = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await ok(
    dir,
    "add",
    "place",
    "Fen",
    "--id",
    "fen",
    "--exit",
    "marsh-path:15",
  );
  await ok(dir, "add", "place", "The Marsh Path", "--text", "m");
  return dir;
};

describe("exit --remove of an exit that leads nowhere", () => {
  it(
    "removes it when only the from place exists, with and without --both",
    async () => {
      for (const extra of [[], ["--both"], ["--gm-reply"]]) {
        const dir = await campaign();
        expect(exitsOf(dir, "fen")).toContain("marsh-path");
        await ok(dir, "exit", "fen", "marsh-path", "--remove", ...extra);
        expect(exitsOf(dir, "fen")).not.toContain("marsh-path");
        await ok(dir, "check");
      }
    },
    120_000 * SLOW,
  );

  it(
    "names the id that is missing: the typed target, or the from place",
    async () => {
      const dir = await campaign();
      const gone = await bardoIn(
        dir,
        "exit",
        "fen",
        "nowhere",
        "--remove",
        "--gm-reply",
      );
      expect(gone.code).toBe(2);
      expect(gone.stderr + gone.stdout).toContain("“nowhere”");
      const noFrom = await bardoIn(
        dir,
        "exit",
        "zzz",
        "marsh-path",
        "--remove",
        "--gm-reply",
      );
      expect(noFrom.stderr + noFrom.stdout).toContain("“zzz”");
      const add = await bardoIn(
        dir,
        "exit",
        "fen",
        "marsh-path",
        "--minutes",
        "3",
        "--gm-reply",
      );
      expect(add.stderr + add.stdout).toContain("“marsh-path”");
    },
    120_000 * SLOW,
  );

  it(
    "the DANGLING_EXIT warning says to add the place with that id or remove the exit",
    async () => {
      const dir = copyExample();
      made.push(join(dir, ".."));
      const r = await ok(
        dir,
        "add",
        "place",
        "Fen",
        "--id",
        "fen",
        "--exit",
        "marsh-path:15",
      );
      const text = r.stdout + r.stderr;
      expect(text).toContain("--id marsh-path");
      expect(text).toContain("bardo exit fen marsh-path --remove");
    },
    120_000 * SLOW,
  );
});
