// The player's own dice (roll --faces), pools sized by a stat, and values that start with "-".
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoBin, bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
const fresh = () => {
  const d = copyExample();
  made.push(join(d, ".."));
  return d;
};
afterAll(() => {
  for (const d of made) cleanup(d);
});
const diceLog = (dir: string) =>
  readFileSync(join(dir, ".bardo/dice.jsonl"), "utf8")
    .trim()
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => JSON.parse(l));
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const refused = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}`).not.toBe(0);
  return r.stdout + r.stderr;
};
const playerRolls = (dir: string) =>
  ok(dir, "setup", "answer", "dice", "I roll my own", "--rolled-by", "player");

describe("bardo roll --faces", () => {
  it("is refused until the session zero answer says the player rolls", async () => {
    const dir = fresh();
    const before = await refused(
      dir,
      "roll",
      "2d6",
      "--who",
      "wren",
      "--faces",
      "4,2",
    );
    expect(before).toContain("--rolled-by player");
    await playerRolls(dir);
    await ok(dir, "roll", "2d6", "--who", "wren", "--faces", "4,2");
  });

  it("records the faces, marks them, and undoes like any roll", async () => {
    const dir = fresh();
    await playerRolls(dir);
    const r = await ok(
      dir,
      "roll",
      "2d6+1",
      "--who",
      "wren",
      "--faces",
      "4,2",
      "--reason",
      "jump",
    );
    expect(r.stdout).toContain("= 7 (player-rolled)");
    expect(diceLog(dir).at(-1)).toMatchObject({ source: "player", total: 7 });
    expect((await ok(dir, "history")).stdout).toContain("player-rolled");
    for (const view of [["--rolls"], ["--rolls", "--gm"]])
      expect((await ok(dir, "history", ...view)).stdout).toContain(
        "[player-rolled]",
      );
    const again = await ok(
      dir,
      "roll",
      "2d6+1",
      "--who",
      "wren",
      "--faces",
      "6,6",
      "--reason",
      "jump",
    );
    expect(again.stdout).toContain("repeats");
    await ok(dir, "undo", "--gm");
    expect((await ok(dir, "history", "--rolls")).stdout).toContain("[voided]");
  });

  it("takes Fudge faces that start with a minus sign", async () => {
    const dir = fresh();
    await playerRolls(dir);
    // the built bin: joining the value to its flag happens before the parser (main.ts)
    const r = bardoBin(dir, [
      "roll",
      "2dF",
      "--who",
      "wren",
      "--faces",
      "-1,0",
    ]);
    expect(r.stdout).toContain("= -1");
  });

  it("refuses faces that do not fit the dice, a --gm roll and anyone outside the party", async () => {
    const dir = fresh();
    await playerRolls(dir);
    const wren = ["--who", "wren"];
    for (const [faces, says] of [
      ["4", "too few"],
      ["4,2,1", "more faces"],
      ["4,7", "shows 1 to 6"],
      ["9", "shows 1 to 6"],
      ["six", "not their total"],
    ])
      expect(
        await refused(dir, "roll", "2d6", ...wren, "--faces", faces ?? ""),
      ).toContain(says);
    expect(
      await refused(dir, "roll", "2d6", ...wren, "--faces", "4,2", "--gm"),
    ).toContain("--gm");
    expect(await refused(dir, "roll", "2d6", "--faces", "4,2")).toContain(
      "party",
    );
    // in the party's room, so the party has met them
    const at = /^at: (\S+)$/m.exec(
      readFileSync(join(dir, "characters/wren.md"), "utf8"),
    )?.[1];
    await ok(dir, "add", "npc", "Bram", "--at", at ?? "");
    expect(
      await refused(dir, "roll", "2d6", "--who", "bram", "--faces", "4,2"),
    ).toContain("party");
  });
});

describe("a pool sized by a stat", () => {
  it("points fight initiative at --order, and you-decide takes player dice back", async () => {
    const dir = fresh();
    await ok(dir, "counter", "wren", "omen", "=4");
    await ok(dir, "set", "wren", "--secret", "omen=4");
    const out = await refused(
      dir,
      "fight",
      "start",
      "wren",
      "hollis",
      "--initiative",
      "{omen}d6",
      "--force",
      "--reason",
      "test",
    );
    expect(out).toContain("--order");
    expect(out).not.toContain("--gm");
    await playerRolls(dir);
    await ok(dir, "setup", "answer", "dice", "--you-decide");
    expect(
      await refused(dir, "roll", "2d6", "--who", "wren", "--faces", "4,2"),
    ).toContain("--rolled-by player");
  });

  it("rolls that many dice, and refuses a secret stat unless --gm", async () => {
    const dir = fresh();
    await ok(dir, "counter", "wren", "agi", "=3");
    await ok(dir, "roll", "{agi}d6>=5", "--who", "wren", "--reason", "sneak");
    expect(diceLog(dir).at(-1).terms[0].dice).toHaveLength(3);
    await ok(dir, "counter", "wren", "omen", "=4");
    await ok(dir, "set", "wren", "--secret", "omen=4");
    expect(await refused(dir, "roll", "{omen}d6", "--who", "wren")).toContain(
      "--gm",
    );
    await ok(dir, "roll", "{omen}d6", "--who", "wren", "--gm");
  });
});

describe("values that start with a minus sign", () => {
  it('takes --band "-6:miss" with a space and "6-:miss"', async () => {
    const dir = fresh();
    for (const [id, miss] of [
      ["spaced", "-6:miss"],
      ["trailing", "6-:miss"],
    ]) {
      const r = bardoBin(dir, [
        "rules",
        "add",
        id ?? "",
        "--roll",
        "2d6",
        "--band",
        "10+:success",
        "--band",
        "7-9:partial",
        "--band",
        miss ?? "",
      ]);
      expect(r.stdout).toContain("-6: miss");
    }
  });
  it("names a bad band by its place", async () => {
    const dir = fresh();
    expect(
      await refused(
        dir,
        "rules",
        "add",
        "bad",
        "--roll",
        "2d6",
        "--band",
        "10+:success",
        "--band",
        "low:miss",
      ),
    ).toContain("Band 2");
  });
});
