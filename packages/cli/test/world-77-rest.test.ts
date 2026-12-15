// Issue #77 (world-simulation audit), the rest: a hidden way one party member found, the market's
// last-seen prices, the calendar switch, and the wording of money, give, equip, an undone buy, the
// oracle's history, item tables, an overnight routine slot and a faction with no members.
import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
// the salt the example's buy made: an id made from its event
const saltId = (dir: string) =>
  readdirSync(join(dir, "things"))
    .find((n) => /^salt-e[0-9a-f]{12}\.md$/.test(n))
    ?.replace(/\.md$/, "") ?? "salt-e?";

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
  (await bardoIn(dir, ...args, "--json")).json?.error;

describe("world simulation, the rest (issue #77)", () => {
  it("says which party member has not found a hidden way another one knows", async () => {
    const dir = salt();
    await ok(dir, "module", "on", "exploration");
    await ok(dir, "add", "place", "Cave", "--gm", "--id", "cave");
    await ok(dir, "exit", AT, "cave", "--minutes", "30", "--gm");
    await ok(dir, "add", "place", "Shed");
    await ok(dir, "exit", AT, "shed", "--minutes", "10", "--gm");
    // a secret place and a hidden way nobody in the party knows read as nothing there at all
    expect(await error(dir, "travel", "oda", "pell", "--to", "cave")).toEqual({
      code: "UNKNOWN_ENTITY",
      // the party's reply quotes no id typed (issue #68)
      message: "No place has the id “…” (--to).",
      hint: "--gm-reply gives the whole reply.",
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
    expect(await error(dir, "give", saltId(dir), "--to", "oda")).toMatchObject({
      message: "Salt is already there.",
    });
    expect(await error(dir, "equip", "pell", saltId(dir))).toMatchObject({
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
    const hooded = await error(dir, "equip", "hooded-pilgrim", saltId(dir));
    expect(hooded).toMatchObject({
      message: "a hooded pilgrim does not carry Salt in hand.",
    });
    expect(JSON.stringify(hooded)).not.toContain("Vessa");
  });
  // PR #108 review: Lens.display names a secret place (it has no shown_as), so no refusal names
  // one the party has not discovered; the GM's reply still does
  it("no trade or give refusal names a secret place the party has not discovered", async () => {
    const dir = salt();
    await ok(dir, "module", "on", "exploration");
    await ok(
      dir,
      "add",
      "place",
      "The Drowned Chapel",
      "--gm",
      "--id",
      "the-drowned-chapel",
    );
    await ok(dir, "add", "npc", "Brin", "--at", "the-drowned-chapel");
    const chapel = "the-drowned-chapel";
    const cases = [
      ["buy", "oda", "grain", "--at", chapel],
      ["buy", "brin", "grain"],
      ["give", saltId(dir), "--into", chapel],
      ["give", saltId(dir), "--out-of", chapel, "--to", "oda"],
    ];
    for (const args of cases)
      expect(
        JSON.stringify(await error(dir, ...args)),
        args.join(" "),
      ).not.toContain("Drowned");
    expect(await error(dir, "buy", "oda", "grain", "--at", chapel)).toEqual({
      code: "UNKNOWN_ENTITY",
      message: "No place has the id “…” (--at).",
      hint: "--gm-reply gives the whole reply.",
    });
    expect(await error(dir, "buy", "brin", "grain")).toMatchObject({
      code: "UNKNOWN_ENTITY",
      message: "Nothing has the id “…” (<character>).",
    });
    expect(
      await error(dir, "buy", "brin", "grain", "--gm-reply"),
    ).toMatchObject({
      code: "NO_MARKET",
      message: "There is no market of the seeded world at The Drowned Chapel.",
    });
    expect(
      await error(dir, "buy", "oda", "grain", "--at", chapel, "--gm-reply"),
    ).toMatchObject({ message: "Oda is not at The Drowned Chapel." });
  });
  // PR #108 second review: give --out-of a secret place with no --to named it ("… lies nowhere"),
  // and give --to one confirmed it; a party character standing in one may trade and give there
  it("give names no secret place the party has not found, and one a character stands in works", async () => {
    const dir = salt();
    await ok(dir, "module", "on", "exploration");
    await ok(dir, "add", "place", "The Sunken Vault", "--gm", "--id", "cave");
    await ok(dir, "add", "thing", "Relic", "--at", "cave");
    for (const args of [
      ["give", "relic", "--out-of", "cave"],
      ["give", saltId(dir), "--to", "cave"],
      ["give", "relic", "--to", "cave"],
    ]) {
      const refused = await error(dir, ...args);
      expect(refused, args.join(" ")).toEqual({
        code: "UNKNOWN_ENTITY",
        // the relic lies at the secret place: it is the first id nothing has
        message: `Nothing has the id “…” (${args[1] === "relic" ? "<thing>" : args[2]}).`,
        hint: "--gm-reply gives the whole reply.",
      });
    }
    expect(
      await error(dir, "give", "relic", "--out-of", "cave", "--gm-reply"),
    ).toMatchObject({ code: "BAD_LOCATION" });
    await ok(dir, "move", "oda", "--to", "cave", "--force", "--reason", "fell");
    expect(
      (
        await bardoIn(
          dir,
          "buy",
          "oda",
          "grain",
          "--at",
          "cave",
          "--price",
          "1",
        )
      ).code,
    ).toBe(0);
    await ok(dir, "give", "relic", "--to", "oda");
  });
  it("an undone buy keeps the good's name in the party's history", async () => {
    const dir = salt();
    await ok(dir, "buy", "oda", "grain", "--qty", "2");
    await ok(dir, "undo", "--gm");
    const h = (await ok(dir, "history")).stdout;
    expect(h).toContain("Oda bought 2 × Grain for");
    expect(h).not.toMatch(/× grain-e\d+/);
  });
  // PR #108 review: a stack that still stands is named as the view names it now
  it("a bought stack renamed later reads by its new name in history", async () => {
    const dir = salt();
    await ok(dir, "buy", "oda", "grain", "--qty", "2");
    const made = readdirSync(join(dir, "things")).find((f) =>
      f.startsWith("grain-e"),
    );
    const file = join(dir, "things", made ?? "missing");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace('name: "Grain"', 'name: "Barley"'),
    );
    expect((await ok(dir, "history")).stdout).toContain(
      "Oda bought 2 × Barley for",
    );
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
    // the split follows the calendar's day (PR #108 review)
    const cal = join(dir, "rules/world/calendar.md");
    writeFileSync(
      cal,
      readFileSync(cal, "utf8").replace(
        "hours per day: 24",
        "hours per day: 20",
      ),
    );
    await ok(dir, "module", "on", "calendar");
    expect(
      await error(
        dir,
        "world",
        "routine",
        "brannoc",
        "--home",
        AT,
        "--slot",
        `18:00-04:00 ${AWAY}`,
      ),
    ).toMatchObject({
      message:
        "A slot stays inside one day, so 18:00-04:00 must be split in two: 18:00-20:00 and 00:00-04:00, each a --slot.",
    });
    // a start past the day's end has no first half to split off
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
      message:
        "The routine cannot be used: a slot runs past the end of the day (a day has 20 hours).",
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
