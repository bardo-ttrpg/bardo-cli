// Issue #185: --file, --recap-file and --svg go through the shared readers and writer.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  bardoBin,
  cleanup,
  copyExample,
  spawnBounded,
  tempDir,
} from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

const campaign = (...modules: string[]) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  for (const m of modules)
    expect(bardoBin(dir, ["module", "on", m]).code, m).toBe(0);
  return dir;
};
const outside = () => {
  const d = tempDir();
  made.push(d);
  return d;
};
// Windows has no named pipes in the file system: Git Bash's mkfifo makes a file Node does not see as one
const fifo = (path: string) =>
  process.platform !== "win32" && spawnBounded("mkfifo", [path]).status === 0;
const codeOf = (r: ReturnType<typeof bardoBin>) =>
  (r.json?.error as { code?: string; message?: string } | undefined) ?? {};

const uses = [
  {
    name: "handout --file",
    setup: () => {
      const dir = campaign("players");
      expect(
        bardoBin(dir, ["player", "add", "Bo", "--plays", "tamsin"]).code,
      ).toBe(0);
      return dir;
    },
    run: (dir: string, f: string) =>
      bardoBin(dir, ["handout", "Bo", "--file", f, "--json"]),
  },
  {
    name: "session end --recap-file",
    setup: () => {
      const dir = campaign();
      expect(bardoBin(dir, ["session", "start"]).code).toBe(0);
      return dir;
    },
    run: (dir: string, f: string) =>
      bardoBin(dir, ["session", "end", "--recap-file", f, "--json"]),
  },
];

describe.each(uses)("$name", ({ setup, run }) => {
  it("reads a file in the campaign folder, given directly or by a link", () => {
    const dir = setup();
    writeFileSync(join(dir, "t.txt"), "They rested by the ford.");
    symlinkSync(join(dir, "t.txt"), join(outside(), "l.txt"));
    expect(run(dir, join(dir, "t.txt")).code).toBe(0);
  });

  it("refuses a file outside the campaign, also through a link inside it", () => {
    const dir = setup();
    const o = outside();
    writeFileSync(join(o, "t.txt"), "OUTSIDE-CANARY");
    symlinkSync(join(o, "t.txt"), join(dir, "l.txt"));
    for (const f of [join(o, "t.txt"), join(dir, "l.txt")]) {
      const r = run(dir, f);
      expect(codeOf(r).code).toBe("USAGE");
      expect(codeOf(r).message).toContain("outside the campaign folder");
      expect(r.stdout).not.toContain("OUTSIDE-CANARY");
    }
  });

  it("refuses a file over the cap, a directory and a missing file, and names why", () => {
    const dir = setup();
    const o = dir;
    const big = join(o, "big.txt");
    writeFileSync(big, "x".repeat(1024 * 1024 + 1));
    const r = run(dir, big);
    expect(r.code).not.toBe(0);
    expect(codeOf(r).code).toBe("USAGE");
    expect(codeOf(r).message).toContain("over");
    const d = run(dir, o);
    expect(codeOf(d).code).toBe("USAGE");
    expect(codeOf(d).message).toContain("not a regular file");
    expect(codeOf(run(dir, join(o, "nope.txt"))).message).toContain(
      "cannot be read",
    );
  });

  it(
    "refuses a pipe at once instead of waiting on it",
    () => {
      const dir = setup();
      const p = join(dir, "p.pipe");
      if (!fifo(p)) return;
      const r = run(dir, p);
      expect(r.code).not.toBe(0);
      expect(codeOf(r).message).toContain("not a regular file");
    },
    30_000 * SLOW,
  );
});

describe("map --svg", () => {
  const svgOf = (dir: string, path: string) =>
    bardoBin(dir, ["map", "--svg", path, "--json"]);

  it("writes through a staged file: no temp file is left, and a rewrite replaces it", () => {
    const dir = campaign("exploration");
    expect(svgOf(dir, "maps/a.svg").code).toBe(0);
    expect(svgOf(dir, "maps/a.svg").code).toBe(0);
    expect(readFileSync(join(dir, "maps/a.svg"), "utf8")).toMatch(/^<svg /);
    expect(readdirSync(join(dir, "maps"))).toEqual(["a.svg"]);
  });

  it("refuses a folder that is a link into .bardo/", () => {
    const dir = campaign("exploration");
    symlinkSync(join(dir, ".bardo"), join(dir, "bl"), "dir");
    expect(codeOf(svgOf(dir, "bl/x.svg")).code).toBe("NOT_SVG");
    expect(existsSync(join(dir, ".bardo/x.svg"))).toBe(false);
  });

  it("refuses a link out, a link as the file, a folder, a file under a file and a pipe", () => {
    const dir = campaign("exploration");
    const o = outside();
    symlinkSync(o, join(dir, "out"), "dir");
    expect(codeOf(svgOf(dir, "out/x.svg")).code).toBe("NOT_SVG");
    expect(existsSync(join(o, "x.svg"))).toBe(false);
    writeFileSync(join(o, "t.svg"), "<svg></svg>");
    symlinkSync(join(o, "t.svg"), join(dir, "l.svg"));
    expect(codeOf(svgOf(dir, "l.svg")).code).toBe("NOT_SVG");
    expect(readFileSync(join(o, "t.svg"), "utf8")).toBe("<svg></svg>");
    mkdirSync(join(dir, "folder.svg"));
    expect(codeOf(svgOf(dir, "folder.svg")).code).toBe("NOT_SVG");
    writeFileSync(join(dir, "plain.txt"), "x");
    expect(codeOf(svgOf(dir, "plain.txt/x.svg")).code).toBe("NOT_SVG");
    const p = join(dir, "p.svg");
    if (fifo(p)) expect(codeOf(svgOf(dir, "p.svg")).code).toBe("NOT_SVG");
  });
});
