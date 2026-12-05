// Issue #77 (world-simulation audit), the rest: a hidden way one party member found, the market's
// last-seen prices, the calendar switch, and the wording of money, give, equip, an undone buy, the
// oracle's history, item tables, an overnight routine slot and a faction with no members.
import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { guideAll } from "../src/templates/guide.ts";
import { bardoIn, cleanup, tempDir } from "./helpers.ts";

const SALT = fileURLToPath(
  new URL("../../../examples/the-salt-road", import.meta.url),
);
const AT = "drosdraedale-0a114e";
const AWAY = "raedaegard-bf58b7";
const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const salt = () => {
  const home = tempDir();
  made.push(home);
  const dir = join(home, "c");
  cpSync(SALT, dir, { recursive: true });
  return dir;
};
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const error = async (dir: string, ...args: string[]) =>
  ((await bardoIn(dir, ...args, "--json")).json as { error: unknown }).error;

describe("world simulation, the rest (issue #77)", () => {
  it("says which party member has not found a hidden way another one knows", async () => {
    const dir = salt();
    await ok(dir, "module", "on", "exploration");
    await ok(dir, "add", "place", "Cave", "--gm");
    await ok(dir, "exit", AT, "cave", "--minutes", "30", "--gm");
    await ok(dir, "add", "place", "Shed");
    await ok(dir, "exit", AT, "shed", "--minutes", "10", "--gm");
    // a secret place and a hidden way nobody in the party knows read as nothing there at all
    expect(await error(dir, "travel", "oda", "pell", "--to", "cave")).toEqual({
      code: "UNKNOWN_ENTITY",
      message: "No place has the id “cave”.",
      hint: null,
    });
    expect(
      await error(dir, "travel", "oda", "pell", "--to", "shed"),
    ).toMatchObject({ code: "NO_ROUTE" });
    await ok(dir, "travel", "pell", "--to", AWAY);
    await ok(dir, "discover", "cave", "--by", "oda");
    await ok(dir, "discover", "shed", "--by", "oda");
    await ok(dir, "travel", "pell", "--to", AT);
    expect(await error(dir, "travel", "oda", "pell", "--to", "cave")).toEqual(
      expect.objectContaining({
        code: "HIDDEN_WAY",
        message: "Pell has not discovered Cave, a secret place.",
      }),
    );
    expect(await error(dir, "move", "pell", "--to", "shed")).toEqual(
      expect.objectContaining({
        code: "HIDDEN_WAY",
        message: "Pell has not found the way from Drosdraedale to Shed.",
      }),
    );
    expect(await error(dir, "travel", "oda", "pell", "--to", "shed")).toEqual(
      expect.objectContaining({
        code: "HIDDEN_WAY",
        message:
          "The only route the party knows from Drosdraedale to Shed goes by a hidden way Pell has not found.",
      }),
    );
  });
  it("dates last-seen prices to when the party left, and says why it knows none while the world simulates", async () => {
    const dir = salt();
    await ok(dir, "module", "off", "simulation");
    await ok(dir, "time", "advance", "2d", "--reason", "wait");
    const left = (await ok(dir, "time")).stdout.match(
      /It is (Day \d+, \d\d:\d\d)/,
    )?.[1];
    await ok(dir, "travel", "oda", "pell", "--to", AWAY);
    expect((await ok(dir, "market")).stdout).toContain(
      `Drosdraedale (Marks, as of ${left}):`,
    );
    await ok(dir, "module", "on", "simulation");
    const said = (await ok(dir, "market")).stdout;
    expect(said).not.toContain("has been to none");
    expect(said).toContain(
      "No market where the view stands: while the world simulates",
    );
  });
  it("the guide says switching the calendar re-rolls today's weather and prices", () => {
    expect(guideAll("X", ["world", "calendar"])).toContain(
      "switching this module on or off re-rolls today's weather and prices at once, with no time passing",
    );
  });
  it("money, give and equip refusals name people and things as the view knows them", async () => {
    const dir = salt();
    expect(
      await error(dir, "pay", "oda", "pell", "900m", "mark"),
    ).toMatchObject({ message: expect.stringMatching(/^Oda holds /) });
    expect(await error(dir, "give", "salt-e43", "--to", "oda")).toMatchObject({
      message: "Salt is already there.",
    });
    expect(await error(dir, "equip", "pell", "salt-e43")).toMatchObject({
      message: "Pell does not carry Salt in hand.",
    });
    // a hidden name stays hidden: the refusal reads the NPC as the party sees them
    await ok(
      dir,
      "add",
      "npc",
      "Vessa",
      "--shown-as",
      "a hooded pilgrim",
      "--at",
      AT,
    );
    const hooded = await error(dir, "equip", "hooded-pilgrim", "salt-e43");
    expect(hooded).toMatchObject({
      message: "a hooded pilgrim does not carry Salt in hand.",
    });
    expect(JSON.stringify(hooded)).not.toContain("Vessa");
  });
  it("an undone buy keeps the good's name in the party's history", async () => {
    const dir = salt();
    await ok(dir, "buy", "oda", "grain", "--qty", "2");
    await ok(dir, "undo");
    const h = (await ok(dir, "history")).stdout;
    expect(h).toContain("Oda bought 2 × Grain for");
    expect(h).not.toMatch(/× grain-e\d+/);
  });
  it("the oracle's history parts the question from the answer", async () => {
    const dir = salt();
    await ok(dir, "module", "on", "oracle");
    await ok(dir, "oracle", "is the bridge out", "--odds", "likely");
    expect((await ok(dir, "history")).stdout).toMatch(
      /Asked the oracle \(likely\): is the bridge out\? Answer: (yes|no)/,
    );
  });
  it("bardo item leaves the oracle's inspiration tables out", async () => {
    const dir = salt();
    await ok(dir, "module", "on", "oracle", "items");
    expect((await ok(dir, "item")).stdout).not.toContain("inspiration");
  });
  it("an overnight routine slot is refused with how to split it", async () => {
    const dir = salt();
    expect(
      await error(
        dir,
        "world",
        "routine",
        "brannoc",
        "--home",
        AT,
        "--slot",
        `22:00-06:00 ${AWAY}`,
      ),
    ).toMatchObject({
      code: "BAD_ROUTINE",
      message:
        "A slot stays inside one day, so 22:00-06:00 must be split in two: 22:00-24:00 and 00:00-06:00, each a --slot.",
    });
  });
  it("the GM's view of a faction with no members says none", async () => {
    const dir = salt();
    await ok(dir, "add", "faction", "Empty Hand");
    expect(
      (await ok(dir, "faction", "show", "empty-hand", "--gm")).stdout,
    ).toContain("Members: none\n");
    expect((await ok(dir, "faction", "show", "empty-hand")).stdout).toContain(
      "Members: none known",
    );
  });
});
