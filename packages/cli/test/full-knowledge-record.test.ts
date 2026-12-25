// A witness's full knowledge file never blocks record: the claim goes unwritten, and only the
// GM's side (or the player, for their own character) is told.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

/** A campaign where `id` holds `n` claims. */
const holding = async (id: string, n: number) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await ok(dir, "setup", "done");
  await ok(dir, "add", "npc", "Bram", "--id", "bram", "--at", "ford");
  mkdirSync(join(dir, "knowledge"), { recursive: true });
  const file = join(dir, `knowledge/${id}.md`);
  writeFileSync(
    file,
    `# What ${id} knows\n<!-- bardo:knowledge v1 holder:${id} -->\n\n${Array.from(
      { length: n },
      (_, i) =>
        `- Saw thing ${i}. <!-- k:k_${String(i).padStart(24, "0")} observed ev:2 t:0 about:event:ev-2 rev:2 -->`,
    ).join("\n")}\n`,
  );
  await ok(dir, "check", "--accept");
  return { dir, file };
};

describe("record with a full knowledge file", () => {
  it("records, leaves the file alone, tells only the GM of an NPC, and undoes", async () => {
    const { dir, file } = await holding("bram", 400);
    const before = readFileSync(file, "utf8");
    const reply = await ok(dir, "record", "The bell rings.", "--who", "bram");
    expect(reply).not.toMatch(/full|bram|Bram/);
    const json = await ok(
      dir,
      "record",
      "The bell rings twice.",
      "--who",
      "bram,wren",
      "--json",
    );
    expect(json).not.toMatch(/full|bram|Bram|unwritten/);
    expect(readFileSync(file, "utf8")).toBe(before);
    const gm = await ok(dir, "record", "Again.", "--who", "bram", "--gm-reply");
    expect(gm).toMatch(/KNOWLEDGE_FULL.*Bram/);
    await ok(dir, "undo", "--gm");
    await ok(dir, "check");
  });

  it("tells the player when their own character's file is full", async () => {
    const { dir } = await holding("wren", 400);
    const reply = await ok(dir, "record", "The bell rings.", "--who", "wren");
    expect(reply).toMatch(/KNOWLEDGE_FULL.*Wren/);
  });

  it("check --gm warns before a file is full, and offers no forget", async () => {
    const near = await holding("bram", 320);
    const soon = await ok(near.dir, "check", "--gm");
    expect(soon).toMatch(/KNOWLEDGE_NEARLY_FULL/);
    expect(await ok(near.dir, "check")).not.toMatch(/KNOWLEDGE_/);
    const full = await holding("bram", 400);
    const said = await ok(full.dir, "check", "--gm");
    expect(said).toMatch(/KNOWLEDGE_FULL/);
    expect(said).not.toMatch(/--forget/);
  });
});
