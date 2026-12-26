// Zones in the fight view (zone-<name> conditions), and the guide's multi-target and mass battle recipes.
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
const fresh = () => {
  const d = copyExample();
  made.push(join(d, ".."));
  return d;
};
afterAll(() => {
  for (const d of made) cleanup(d);
});
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const rule = async (dir: string, id: string, ...effects: string[]) => {
  await ok(
    dir,
    ...["rules", "add", id, "--roll", "2d6", "--tie", "stalemate"],
    ...["--band", "7+:hit", "--band=-6:miss"],
    ...effects.flatMap((e) => ["--effect", e]),
  );
  await ok(dir, "rules", "approve", id);
};

describe("fight zones", () => {
  it("lists who is in which zone, to the party and the GM", async () => {
    const dir = fresh();
    await ok(dir, "fight", "start", "wren", "tamsin", "hollis");
    expect((await ok(dir, "fight")).stdout).not.toContain("Zones");
    await ok(dir, "condition", "wren", "add", "zone-gate");
    await ok(dir, "condition", "hollis", "add", "zone-gate");
    await ok(dir, "condition", "tamsin", "add", "zone-loft");
    for (const gm of [[], ["--gm"]]) {
      expect((await ok(dir, "fight", ...gm)).stdout).toMatch(
        /Zones: .*gate: (Wren, Hollis|Hollis, Wren)/,
      );
      expect((await ok(dir, "fight", ...gm, "--json")).json).toMatchObject({
        data: {
          order: expect.arrayContaining([
            expect.objectContaining({ id: "tamsin", zone: "loft" }),
          ]),
        },
      });
    }
  });

  it("shows a player nothing of a zone given in secret", async () => {
    const play = async (zone: string) => {
      const dir = fresh();
      await rule(
        dir,
        "shove",
        `hit: target gains zone-${zone}`,
        `miss: target gains zone-${zone}`,
      );
      await ok(
        dir,
        "fight",
        "start",
        "wren",
        "hollis",
        "--order",
        "wren,hollis",
      );
      await ok(
        dir,
        ...["roll", "--check", "shove", "--who", "wren", "--target", "hollis"],
        ...["--gm", "--reason", "unseen"],
      );
      expect((await ok(dir, "fight", "--gm")).stdout).toContain(zone);
      return [
        (await ok(dir, "fight")).stdout,
        (await ok(dir, "fight", "--json")).json,
      ];
    };
    expect(await play("loft")).toEqual(await play("cellar"));
  });
});

describe("guide recipes", () => {
  it("one action on several targets: a check per target with its own reason, no re-roll flag", async () => {
    const dir = fresh();
    await ok(dir, "counter", "wren", "mana", "=6");
    await rule(
      dir,
      "bolt",
      "cost: self mana -3",
      "hit: target hp -1",
      "miss: target hp -1",
    );
    for (const target of ["hollis", "tamsin"]) {
      const r = await ok(
        dir,
        ...["roll", "--check", "bolt", "--who", "wren", "--target", target],
        ...["--reason", `bolt at ${target}`, "--json"],
      );
      expect(JSON.stringify(r.json)).not.toContain("REROLL");
    }
  });

  it("mass battle: units with sides, a clash rule and the defeat rule", async () => {
    const dir = fresh();
    for (const unit of ["Spears", "Raiders"]) {
      await ok(dir, "add", "npc", unit, "--at", "lantern-inn");
      await ok(dir, "counter", unit.toLowerCase(), "hp", "=2");
    }
    await rule(dir, "clash", "hit: target hp -2", "miss: self hp -2");
    await ok(dir, "fight", "settings", "--defeat", "hp<=0");
    await ok(
      dir,
      "fight",
      "start",
      "--side",
      "ours:spears",
      "--side",
      "theirs:raiders",
    );
    await ok(
      dir,
      "roll",
      "--check",
      "clash",
      "--who",
      "spears",
      "--target",
      "raiders",
    );
    expect((await ok(dir, "fight", "--gm")).stdout).toMatch(
      /Only \w+ is still standing/,
    );
  });
});
