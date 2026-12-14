// A command that writes refuses a GM-only copy of an id as the unchanged build does, whichever
// way it decides: under the lock, or by a probe that answers without it (commitProbed: counter,
// learn, fight, story, rules, world, tell and distrust). A party view reads past the copy.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

const COPIES: Record<string, string> = {
  "npcs/hollis-copy.md":
    '---\nbardo: npc\nid: hollis\nname: "Hollis"\nat: lantern-inn\n---\n\nX.\n',
};
// what the unchanged build says to a party command, whatever the copy
const MAIN = {
  code: 4,
  stdout: "",
  stderr:
    "error BAD_FILE: A campaign file cannot be read. Fix it by hand, then run bardo check.\nhint: The party view could not be built, so Bardo shows no details. Run bardo check, fix what it reports, then run the command again.\n",
};

const files = (dir: string) =>
  new Map(
    (readdirSync(dir, { recursive: true }) as string[])
      .filter((f) => /\.(md|json|jsonl)$/.test(f))
      .map((f) => [f, readFileSync(join(dir, f), "utf8")] as const),
  );
const withCopy = (path: string) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), COPIES[path] ?? "");
  return dir;
};

/** Each decides through a probe (commitProbed), by its no-op or its refusal, or under the lock. */
const WRITES: readonly string[][] = [
  ["condition", "wren", "remove", "prone"],
  ["condition", "wren", "add", "prone"],
  ["world", "seed"],
  ["rules", "approve", "nope"],
  ["distrust", "tamsin", "hollis"],
  ["tell", "wren", "tamsin", "--about", "hollis"],
  ["fight", "settings", "--round", "6s"],
  ["clue", "add", "A sign", "--points-to", "hollis"],
  ["set", "wren", "grit=3"],
  ["record", "Smoke rises."],
];

describe("a command that writes, beside a GM-only copy of an id", () => {
  // the unchanged build refuses these only at its first read of the entities: the codes are the
  // same, the copy's presence is what refuses
  for (const copy of Object.keys(COPIES))
    describe(copy, () => {
      for (const args of WRITES)
        it(args.join(" "), async () => {
          const dir = withCopy(copy);
          const before = files(dir);
          for (const flags of [[], ["--json"]]) {
            const r = await bardoIn(dir, ...flags, ...args);
            if (flags.length === 0) {
              expect({
                code: r.code,
                stdout: r.stdout,
                stderr: r.stderr,
              }).toEqual(MAIN);
            } else {
              expect(r.code).toBe(4);
              expect(r.stdout + r.stderr).toContain("BAD_FILE");
              expect(r.stdout + r.stderr).not.toContain("hollis-copy");
            }
            expect(files(dir)).toEqual(before);
          }
        });
    });

  // refused here where the unchanged build lets them through or refuses another way: stricter
  // for a copy, never looser
  it("learn, pause and thread close refuse with BAD_FILE", async () => {
    for (const args of [
      ["learn", "wren", "The bell is silent."],
      ["pause"],
      ["thread", "close", "nope"],
    ]) {
      const dir = withCopy("npcs/hollis-copy.md");
      const before = files(dir);
      const r = await bardoIn(dir, ...args);
      expect(r.code, args.join(" ")).toBe(4);
      expect(r.stderr, args.join(" ")).toContain("BAD_FILE");
      expect(files(dir)).toEqual(before);
    }
  });
});
