// Issue #275 (follow-up to #270): the GM log readers, history --gm, brief --gm and thing --gm,
// name an entity the party has not learned by its shown-as, in the text and in --json. The stored
// events keep the real names; the line is rendered at read time from the event's own references.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

const REAL = ["Sister Ide", "Silver Locket"];

const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};

/** The example campaign with an event on the hooded pilgrim (Sister Ide) and a hidden locket. */
const campaign = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await ok(dir, "module", "on", "items");
  await ok(
    dir,
    "add",
    "thing",
    "Silver Locket",
    "--shown-as",
    "a tarnished locket",
    "--at",
    "hooded-pilgrim",
  );
  await ok(dir, "equip", "hooded-pilgrim", "tarnished-locket");
  await ok(dir, "bond", "hooded-pilgrim", "wren", "hostile");
  return dir;
};

const SHOWN = "a hooded pilgrim equipped a tarnished locket";
/** Each reader, and the line it prints for the pilgrim's equip event, as the GM reads it. */
const READERS: readonly (readonly [readonly string[], string])[] = [
  [["history", "--gm"], SHOWN],
  [["brief", "--gm"], SHOWN],
  [["thing", "tarnished-locket", "--gm"], SHOWN],
  [["history", "--gm", "--as", "wren"], SHOWN],
  [["brief", "--gm", "--for", "wren"], SHOWN],
  [["thing", "tarnished-locket", "--gm", "--as", "wren"], SHOWN],
];
const LEARNED = "Sister Ide equipped Silver Locket";

const run = async (dir: string, json: boolean, args: readonly string[]) =>
  (await ok(dir, ...args, ...(json ? ["--json"] : []))).stdout;

describe("a GM log reader names an unlearned entity by its shown-as", () => {
  for (const json of [false, true])
    for (const [args, line] of READERS)
      it(`${args.join(" ")}${json ? " --json" : ""}`, async () => {
        const dir = await campaign();
        const out = await run(dir, json, args);
        expect(out).toContain(line);
        for (const real of REAL) expect(out).not.toContain(real);
      });

  for (const json of [false, true])
    it(`after learn --name the real names read${json ? " (--json)" : ""}`, async () => {
      const dir = await campaign();
      for (const [who, name] of [
        ["She gives her name", "hooded-pilgrim"],
        ["It is named", "tarnished-locket"],
      ] as const)
        await ok(dir, "learn", "wren", who, "--name", name);
      for (const [args] of READERS) {
        const out = await run(dir, json, args);
        expect(out, args.join(" ")).toContain(LEARNED);
        expect(out, args.join(" ")).not.toContain("tarnished locket");
      }
    });

  it("the stored log keeps the real names", async () => {
    const dir = await campaign();
    const log = readFileSync(join(dir, ".bardo", "events.jsonl"), "utf8");
    expect(log).toContain(LEARNED);
  });
});
