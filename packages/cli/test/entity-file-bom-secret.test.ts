import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoBin, bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

const BOM = String.fromCharCode(0xfeff);
const PILGRIM = "npcs/hooded-pilgrim.md";

const campaign = (edit: (text: string) => string, editFirst = false) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  const file = join(dir, PILGRIM);
  const write = () => writeFileSync(file, edit(readFileSync(file, "utf8")));
  if (editFirst) write();
  // a file read as broken from the start fails the commands that read the campaign
  for (const args of [
    ["module", "on", "exploration"],
    ["time", "advance", "2h"],
  ])
    expect(bardoBin(dir, args).code === 0 || editFirst).toBe(true);
  if (!editFirst) write();
  return dir;
};

const whole = async (dir: string, ...args: string[]) => {
  const plain = await bardoIn(dir, ...args);
  const json = await bardoIn(dir, "--json", ...args);
  return {
    code: [plain.code, json.code],
    text: plain.stdout + plain.stderr,
    json: (json.stdout + json.stderr).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "T"),
  };
};

const VIEWS: readonly string[][] = [
  ["scene"],
  ["scene", "--as", "wren"],
  ["brief"],
  ["history"],
  ["map"],
  ["search", "pilgrim"],
  ["search", "cellar"],
  ["check"],
];

describe("an entity file that starts with a byte-order mark", () => {
  it("gives the party, and the GM, what the same file without it gives", async () => {
    const plain = campaign((t) => t);
    const marked = campaign((t) => BOM + t);
    for (const args of [...VIEWS, ["check", "--gm"], ["scene", "--gm"]])
      expect(await whole(marked, ...args), args.join(" ")).toEqual(
        await whole(plain, ...args),
      );
  });

  it("lets a command that writes go ahead and keeps hiding the name and the secret", async () => {
    const run = async (dir: string) => {
      const r = await bardoIn(
        dir,
        "record",
        "Sister Ide carries the cellar key",
      );
      expect(r.code, r.stderr).toBe(0);
      return whole(dir, "history");
    };
    const plain = await run(campaign((t) => t));
    const marked = await run(campaign((t) => BOM + t));
    expect(marked).toEqual(plain);
    expect(marked.text + marked.json).not.toMatch(/Sister Ide|cellar key/);
  });
});

describe("an unindented key straight after an empty secret:", () => {
  const flat = (t: string) => t.replace('\n  carries: "', '\ncarries: "');

  it("is named by check --gm, with its file and line, and fails check", async () => {
    const dir = campaign(flat);
    const r = await bardoIn(dir, "check", "--gm");
    expect(r.code).toBe(2);
    expect(r.stdout).toMatch(
      /error BAD_FILE: carries: follows an empty secret: .*\(line 13\) \[BAD_BLOCK\] \(npcs\/hooded-pilgrim\.md\)/,
    );
  });

  it("never lets a party view print the value, nor a command store it unhidden", async () => {
    const dir = campaign(flat, true);
    bardoBin(dir, ["record", "She carries the cellar key"]);
    for (const args of VIEWS) {
      const w = await whole(dir, ...args);
      expect(w.text + w.json, args.join(" ")).not.toMatch(/cellar key/i);
    }
  });

  it("is left alone once it is indented", async () => {
    const dir = campaign((t) => t);
    expect((await bardoIn(dir, "check", "--gm")).code).toBe(0);
  });
});
