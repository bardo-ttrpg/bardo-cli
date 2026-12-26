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

  it("lists no zone that only those out of the fight hold", async () => {
    const dir = fresh();
    await ok(dir, "fight", "start", "wren", "tamsin", "hollis");
    await ok(dir, "condition", "wren", "add", "zone-gate");
    await ok(dir, "condition", "tamsin", "add", "zone-loft");
    await ok(dir, "fight", "leave", "wren", "--reason", "rides off");
    const { stdout } = await ok(dir, "fight");
    expect(stdout).toContain("Zones: loft: Tamsin");
    expect(stdout).not.toContain("gate:");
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

describe("fight zones the party did not see", () => {
  it("shows a player no zone of a combatant it cannot see", async () => {
    const dir = fresh();
    await ok(dir, "add", "place", "Far");
    await ok(dir, "add", "npc", "Sniper", "--at", "far");
    await ok(
      dir,
      ...["fight", "start", "wren", "sniper", "--force"],
      ...["--reason", "shoots from afar", "--gm-reply"],
    );
    await ok(dir, "condition", "sniper", "add", "zone-ridge", "--gm-reply");
    expect((await ok(dir, "fight", "--gm")).stdout).toContain("ridge");
    expect((await ok(dir, "fight")).stdout).not.toContain("ridge");
  });
});

describe("guide recipes", () => {
  it("name what the commands need to work", async () => {
    const { stdout } = await ok(fresh(), "guide", "recipes");
    // without these: ROLL_WITHOUT_REASON, NOT_HERE, BAD_MODIFIER and no defeat
    expect(stdout).toContain('--label "fireball" --reason "fireball"');
    expect(stdout).toContain('bardo add npc "Spear company" --at <place>');
    expect(stdout).toContain('bardo fight settings --defeat "hp<=0"');
    expect(stdout).toContain("--modifiers=-2..+2");
    expect(stdout).toContain("When the fight ends, `remove` them");
  });

  it("one action on several targets: its own reason per target, no re-roll flag", async () => {
    const dir = fresh();
    // no effects: nothing changes between the rolls, so only the reasons tell them apart
    await rule(dir, "glare");
    const at = async (target: string, reason: string) => {
      const r = await ok(
        dir,
        ...["roll", "--check", "glare", "--who", "wren", "--target", target],
        ...["--reason", reason, "--json"],
      );
      return JSON.stringify(r.json);
    };
    expect(await at("hollis", "glare at hollis")).not.toContain("REROLL");
    expect(await at("tamsin", "glare at tamsin")).not.toContain("REROLL");
    expect(await at("hollis", "glare at tamsin")).toContain("REROLL");
  });

  it("mass battle: units with sides, a clash rule and the defeat rule", async () => {
    const dir = fresh();
    for (const unit of ["Spears", "Raiders"]) {
      await ok(dir, "add", "npc", unit, "--at", "lantern-inn");
      await ok(dir, "counter", unit.toLowerCase(), "hp", "=2");
    }
    await ok(
      dir,
      ...["rules", "add", "clash", "--roll", "2d6", "--tie", "stalemate"],
      ...["--band", "7+:hit", "--band=-6:miss", "--modifiers=-2..+2"],
      ...["--effect", "hit: target hp -2", "--effect", "miss: self hp -2"],
    );
    await ok(dir, "rules", "approve", "clash");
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
      ...["roll", "--check", "clash", "--who", "spears", "--target", "raiders"],
      ...["--mod", "+1", "--mod-reason", "Wren leads them"],
    );
    expect((await ok(dir, "fight", "--gm")).stdout).toMatch(
      /Only \w+ is still standing/,
    );
  });
});
