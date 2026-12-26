// Deck draws without replacement, and NPCs copied from a template.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const campaign = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await run(dir, "setup", "done");
  return dir;
};
const run = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stderr}`).toBe(0);
  return r.stdout;
};
const draw = async (dir: string, ...args: string[]) =>
  (
    await run(dir, "table", "roll", "bag", "--draw", "--reason=pull", ...args)
  ).match(/red|blue|green/g) ?? [];

describe("table roll --draw", () => {
  it("takes every copy once across events, undo returns one, reshuffle returns all", async () => {
    const dir = await campaign();
    await run(
      dir,
      "table",
      "add",
      "bag",
      "--name=Bag",
      "--entry=2: red",
      "--entry=blue",
      "--entry=green",
    );
    const got = [];
    for (let i = 0; i < 4; i++) got.push(...(await draw(dir)));
    expect(got.sort()).toEqual(["blue", "green", "red", "red"]);
    const empty = await bardoIn(dir, "table", "roll", "bag", "--draw");
    expect(empty.code).not.toBe(0);
    expect(empty.stderr).toContain("--reshuffle");
    // successive draws are no re-rolls of each other
    expect(await run(dir, "check", "--gm")).not.toMatch(
      /REROLL|LABELLED_REPEAT/,
    );
    // the --gm deck is its own, still full
    expect(await draw(dir, "--gm", "--count=4")).toHaveLength(4);
    expect((await draw(dir, "--reshuffle", "--count=4")).sort()).toEqual(got);
    await run(dir, "undo", "--gm");
    // the same draw made again after an undo is one
    const again = await bardoIn(
      dir,
      "table",
      "roll",
      "bag",
      "--draw",
      "--reshuffle",
      "--count=4",
      "--reason=pull",
    );
    expect(again.stdout + again.stderr).toContain("repeats");
  });

  it("takes a reshuffle of an untouched deck as the same draw again", async () => {
    const dir = await campaign();
    await run(dir, "table", "add", "bag", "--name=Bag", "--entry=2: red");
    await draw(dir);
    await run(dir, "undo", "--gm");
    const again = await bardoIn(
      dir,
      "table",
      "roll",
      "bag",
      "--draw",
      "--reshuffle",
      "--reason=pull",
    );
    expect(again.stdout + again.stderr).toContain("repeats");
  });

  it("shows the party nothing of the --gm deck", async () => {
    const [a, b] = [await campaign(), await campaign()];
    for (const dir of [a, b])
      await run(dir, "table", "add", "bag", "--name=Bag", "--entry=3: red");
    await run(a, "table", "roll", "bag", "--draw", "--gm", "--count=2");
    const seen = async (dir: string) => [
      (
        await run(
          dir,
          "table",
          "roll",
          "bag",
          "--draw",
          "--reason=pull",
          "--json",
        )
      ).replace(/"pickTotal":\d+/, ""), // the die itself is random
      await run(dir, "history"),
      await run(dir, "scene"),
    ];
    expect(await seen(a)).toEqual(await seen(b));
  });

  it("refuses a dice table, and an unseen draw from the public deck", async () => {
    const dir = await campaign();
    await run(dir, "table", "add", "room", "--from=starter:room");
    expect(
      (await bardoIn(dir, "table", "roll", "room", "--draw")).code,
    ).not.toBe(0);
    await run(dir, "table", "add", "bag", "--name=Bag", "--entry=2: red");
    await run(dir, "add", "npc", "Grub");
    expect(
      (await bardoIn(dir, "table", "roll", "bag", "--draw", "--who=grub")).code,
    ).not.toBe(0);
    expect(await draw(dir, "--who=grub", "--gm")).toEqual(["red"]);
  });
});

describe("add npc --like", () => {
  it("copies the template, several at once, and says nothing of what it copied", async () => {
    const dir = await campaign();
    await run(
      dir,
      "add",
      "npc",
      "Raider",
      "--counter=hp=6",
      "--fact=armed=yes",
      "--secret=loot=silver idol",
      "--gm-text=Cowardly.",
      "--text=A lean raider.",
    );
    const out = await run(
      dir,
      "add",
      "npc",
      "Thug",
      "--like=raider",
      "--count=2",
      "--counter=ac=12",
    );
    expect(out).toContain("thug-1");
    expect(out).toContain("thug-2");
    expect(out).not.toMatch(/secret|GM-only|idol/);
    const file = readFileSync(join(dir, "npcs/thug-2.md"), "utf8");
    for (const s of [
      "Thug 2",
      "hp: 6",
      "ac: 12",
      'armed: "yes"',
      "silver idol",
      "Cowardly.",
      "A lean raider.",
    ])
      expect(file).toContain(s);
  });

  it("keeps --text in the open when the template has GM-only text", async () => {
    const dir = await campaign();
    await run(dir, "add", "npc", "Raider", "--gm-text=Cowardly.");
    await run(dir, "add", "npc", "Thug", "--like=raider", "--text=A scar.");
    const file = readFileSync(join(dir, "npcs/thug.md"), "utf8");
    expect(file.indexOf("A scar.")).toBeGreaterThan(0);
    expect(file.indexOf("A scar.")).toBeLessThan(file.indexOf("## GM only"));
  });

  it("makes no copy when a later one would be refused, and names every one made", async () => {
    const dir = await campaign();
    await run(dir, "add", "npc", "Grub 2");
    const r = await bardoIn(dir, "add", "npc", "Grub", "--count=3");
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain("ID_TAKEN");
    expect(existsSync(join(dir, "npcs/grub-1.md"))).toBe(false);
    const made = JSON.parse(
      await run(dir, "add", "npc", "Thug", "--count=2", "--json"),
    );
    expect(made.data.ids).toEqual(["thug-1", "thug-2"]);
  });

  it("shows the party nothing of a template's hidden side", async () => {
    const seen = async (secret: string) => {
      const dir = await campaign();
      await run(
        dir,
        "add",
        "npc",
        "Raider",
        `--secret=loot=${secret}`,
        `--gm-text=${secret}`,
      );
      await run(dir, "add", "npc", "Thug", "--like=raider", "--at=lantern-inn");
      return [await run(dir, "scene"), await run(dir, "history")];
    };
    expect(await seen("silver idol")).toEqual(await seen("brass key"));
  });

  it("copies only an NPC", async () => {
    const dir = await campaign();
    expect(
      (await bardoIn(dir, "add", "npc", "Twin", "--like=wren")).code,
    ).not.toBe(0);
    expect(
      (await bardoIn(dir, "add", "thing", "Twin", "--like=wren")).code,
    ).not.toBe(0);
  });
});
