// A character never stops learning: a full knowledge file goes on in a new one, at format 3.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r.stdout + r.stderr;
};
const format = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "bardo.json"), "utf8")).bardo;
const at = (dir: string, name: string) => join(dir, "knowledge", name);

/** A campaign where `id` holds 400 claims, its file as an earlier Bardo left it. */
const full = async (id: string) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await ok(dir, "setup", "done");
  await ok(dir, "add", "npc", "Bram", "--id", "bram", "--at", "ford");
  mkdirSync(join(dir, "knowledge"), { recursive: true });
  writeFileSync(
    at(dir, `${id}.md`),
    `# What ${id} knows\n<!-- bardo:knowledge v1 holder:${id} -->\n\n${Array.from(
      { length: 400 },
      (_, i) =>
        `- Saw thing ${i}. <!-- k:k_${String(i).padStart(24, "0")} observed ev:2 t:0 about:event:ev-2 rev:2 -->`,
    ).join("\n")}\n`,
  );
  await ok(dir, "check", "--accept");
  return dir;
};

describe("a full knowledge file", () => {
  it("goes on in a new part; undo takes the part and the format back", async () => {
    const dir = await full("wren");
    const first = readFileSync(at(dir, "wren.md"), "utf8");
    expect(format(dir)).toBe(2);
    await ok(dir, "record", "The bell rings.", "--who", "wren");
    expect(format(dir)).toBe(3);
    expect(readFileSync(at(dir, "wren.md"), "utf8")).toBe(first);
    expect(readFileSync(at(dir, "wren.2.md"), "utf8")).toMatch(/bell rings/);
    await ok(dir, "check");
    expect(await ok(dir, "undo", "--gm")).toMatch(/knowledge of Wren[,.]/);
    expect(format(dir)).toBe(2);
    expect(existsSync(at(dir, "wren.2.md"))).toBe(false);
    await ok(dir, "check");
  });

  it("is read whole by search, brief and scene, and written by tell, learn and time", async () => {
    const dir = await full("wren");
    await ok(dir, "record", "The bell rings.", "--who", "wren");
    await ok(dir, "learn", "wren", "The miller lies.");
    await ok(dir, "record", "A crow watches.", "--who", "bram");
    await ok(dir, "move", "wren", "--to", "ford", "--force", "--reason", "x");
    await ok(dir, "tell", "bram", "wren", "--about", "bram");
    await ok(dir, "set", "bram", "mood=sour");
    await ok(
      dir,
      "time",
      "schedule",
      "The ford floods.",
      "--in",
      "1d",
      "--at",
      "ford",
    );
    await ok(dir, "time", "advance", "2d");
    expect(await ok(dir, "search", "bell")).toMatch(/bell rings/);
    expect(await ok(dir, "search", "thing 399")).toMatch(/thing 399/);
    expect(await ok(dir, "brief", "--gm")).toBeTruthy();
    expect(await ok(dir, "scene", "--as", "wren")).toBeTruthy();
    // a claim of the first part is forgotten where it lies
    await ok(dir, "learn", "wren", "--forget", `k_${"0".repeat(24)}`);
    expect(readFileSync(at(dir, "wren.md"), "utf8")).toMatch(
      /Saw thing 0\. .* forgotten/,
    );
    await ok(dir, "check");
  });

  it("names nobody hidden, whether their file rolled over or not", async () => {
    const dir = await full("bram");
    const json = await ok(dir, "record", "Again.", "--who", "bram", "--json");
    expect(json).not.toMatch(/bram|Bram|format|full/);
    for (const v of ["scene", "history", "check"])
      expect(await ok(dir, v)).not.toMatch(/bram\.2|format 3/);
  });

  it("switching a module keeps format 3, and a newer format is refused", async () => {
    const dir = await full("wren");
    await ok(dir, "record", "The bell rings.", "--who", "wren");
    await ok(dir, "module", "on", "oracle");
    expect(format(dir)).toBe(3);
    const config = readFileSync(join(dir, "bardo.json"), "utf8");
    writeFileSync(
      join(dir, "bardo.json"),
      config.replace('"bardo": 3', '"bardo": 4'),
    );
    const r = await bardoIn(dir, "record", "x");
    expect(r.code).not.toBe(0);
    expect(r.stdout + r.stderr).toMatch(/newer Bardo/);
  });

  it("check finds a missing part", async () => {
    const dir = await full("wren");
    writeFileSync(
      at(dir, "wren.3.md"),
      "# What wren knows\n<!-- bardo:knowledge v1 holder:wren -->\n",
    );
    const r = await bardoIn(dir, "check", "--gm");
    expect(r.stdout + r.stderr).toMatch(/wren\.2\.md is missing/);
  });
});
