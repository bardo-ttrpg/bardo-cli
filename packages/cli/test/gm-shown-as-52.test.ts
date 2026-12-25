// Issues #52 and #260 (F): a --gm view names what the party has not learned by the shown-as the
// party knows it by (`a hooded pilgrim [hooded-pilgrim]`, `shownAs` beside `name` in --json), and
// writes the real name nowhere but a sheet the GM asks for by id (`scene --gm --as <id>`). A name
// the party learned, or one with no shown-as, reads as before; no player view changes (the
// snapshot below was recorded by the build before #68, before these changes).
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const text = async (dir: string, ...args: string[]) =>
  (await ok(dir, ...args)).stdout;
// biome-ignore lint/suspicious/noExplicitAny: a test reads the JSON as it comes
const data = async (dir: string, ...args: string[]): Promise<any> =>
  ((await ok(dir, ...args, "--json")).json as { data?: unknown } | null)?.data;

/** How a --gm sheet the GM asks for by id names what the party calls something else. */
const gmName = (name: string, shownAs: string) =>
  `${shownAs} (GM only, real name: ${name})`;
/**
 * The test campaign with a hidden thing lying at the inn, a hidden place one exit away, a hidden
 * NPC whose name Wren learned, and Hollis, who hides nothing.
 */
const campaign = async () => {
  const dir = copyExample();
  made.push(dir);
  await ok(
    dir,
    "add",
    "thing",
    "Clapper of Ardun",
    "--shown-as",
    "a sacking bundle",
    "--at",
    "lantern-inn",
  );
  await ok(
    dir,
    "add",
    "place",
    "Corvin Hollow",
    "--shown-as",
    "a mossy hollow",
    "--exit",
    "lantern-inn:10",
  );
  await ok(dir, "exit", "lantern-inn", "mossy-hollow", "--minutes", "10");
  await ok(
    dir,
    "add",
    "npc",
    "Brother Cole",
    "--shown-as",
    "a scarred monk",
    "--at",
    "lantern-inn",
  );
  await ok(dir, "learn", "wren", "He gives his name", "--name", "scarred-monk");
  return dir;
};
/** What every player view of the brief and the scene prints, text and --json. */
const partyViews = async (dir: string) => {
  const out: string[] = [];
  for (const args of [
    ["brief"],
    ["brief", "--long"],
    ["brief", "--for", "tamsin"],
    ["scene"],
    ["scene", "--as", "wren"],
    ["scene", "--as", "tamsin"],
  ])
    for (const json of [[], ["--json"]]) {
      const r = await bardoIn(dir, ...args, ...json);
      out.push(`$ bardo ${[...args, ...json].join(" ")}\n${r.stdout}`);
    }
  return out.join("\n");
};

describe("the GM's views name by the party's shown-as beside a hidden name (issue #52)", () => {
  it("scene --gm: people, things, exits and the place, text and --json", async () => {
    const dir = await campaign();
    const t = await text(dir, "scene", "--gm");
    expect(t).toContain(
      "Here: a hooded pilgrim [hooded-pilgrim] (npc) — A pilgrim",
    );
    expect(t).toContain("Things: a sacking bundle [sacking-bundle]");
    expect(t).toContain("a mossy hollow [mossy-hollow] (10 min)");
    // Wren learned the monk's name, so the party knows it; Hollis hides nothing
    expect(t).toContain("Here: Brother Cole [scarred-monk] (npc)\n");
    expect(t).toContain("Here: Hollis [hollis] (npc) —");
    for (const real of ["Sister Ide", "Clapper of Ardun", "Corvin Hollow"])
      expect(t).not.toContain(real);

    const d = await data(dir, "scene", "--gm");
    const [s] = d.scenes;
    const byId = (list: { id: string }[], id: string) =>
      list.find((x) => x.id === id);
    expect(byId(s.present, "hooded-pilgrim")).toMatchObject({
      name: "a hooded pilgrim",
      shownAs: "a hooded pilgrim",
    });
    expect(byId(s.things, "sacking-bundle")).toMatchObject({
      name: "a sacking bundle",
      shownAs: "a sacking bundle",
    });
    expect(byId(s.exits, "mossy-hollow")).toMatchObject({
      name: "a mossy hollow",
      shownAs: "a mossy hollow",
    });
    expect(byId(s.present, "scarred-monk")).not.toHaveProperty("shownAs");
    expect(byId(s.present, "hollis")).not.toHaveProperty("shownAs");
    expect(s.place).not.toHaveProperty("shownAs");

    // where the party stands in a place it knows only by its shown-as, the place itself
    await ok(dir, "move", "wren", "tamsin", "--to", "mossy-hollow");
    expect(await text(dir, "scene", "--gm")).toContain(
      "== a mossy hollow [mossy-hollow] ==",
    );
    expect((await data(dir, "scene", "--gm")).scenes[0].place).toMatchObject({
      name: "a mossy hollow",
      shownAs: "a mossy hollow",
    });
    expect(await text(dir, "brief", "--gm")).toContain(
      "- Wren at a mossy hollow",
    );
  });

  it("scene --gm --as: the sheet of one the party knows only by a shown-as", async () => {
    const dir = await campaign();
    expect(
      await text(dir, "scene", "--gm", "--as", "hooded-pilgrim"),
    ).toContain(
      `Viewing as ${gmName("Sister Ide [hooded-pilgrim]", "a hooded pilgrim")} (GM information`,
    );
    expect(
      (await data(dir, "scene", "--gm", "--as", "hooded-pilgrim")).sheet,
    ).toMatchObject({ name: "Sister Ide", shownAs: "a hooded pilgrim" });
    expect(
      (await data(dir, "scene", "--gm", "--as", "scarred-monk")).sheet,
    ).not.toHaveProperty("shownAs");
  });

  it("brief --gm: who is here and the people here, text and --json", async () => {
    const dir = await campaign();
    for (const args of [
      ["brief", "--gm"],
      ["brief", "--gm", "--long"],
    ]) {
      const t = await text(dir, ...args);
      expect(t).toContain("- Here: a hooded pilgrim [hooded-pilgrim]\n");
      expect(t).toContain("- Here: Brother Cole [scarred-monk]\n");
      expect(t).toContain("- Here: Hollis [hollis]\n");
      // every line that names her: the cap may leave any one of them out
      expect(t).toContain("- a hooded pilgrim [hooded-pilgrim]: grit 1");
      expect(t).not.toContain("Sister Ide");
      const lines = (await data(dir, ...args)).briefSections.flatMap(
        (s: { briefLines: string[] }) => s.briefLines,
      );
      expect(lines).toContain("Here: a hooded pilgrim [hooded-pilgrim]");
      expect(lines).toContain("Here: Brother Cole [scarred-monk]");
    }
  });

  it("brief --gm: no line the word cap keeps holds the real name", async () => {
    const dir = copyExample();
    made.push(dir);
    await ok(
      dir,
      "add",
      "npc",
      "Brother Cole",
      "--id",
      "cowled-monk",
      "--shown-as",
      "a cowled monk",
      "--at",
      "lantern-inn",
    );
    // a long limit leaves room for short lines alone: the cap keeps other lines at each length
    for (const words of [340, 380]) {
      await ok(
        dir,
        "limits",
        "add",
        "line",
        Array(words).fill("hush").join(" "),
      );
      const brief = await text(dir, "brief", "--gm");
      expect(brief, `${words} words`).not.toContain("Brother Cole");
      await ok(dir, "undo", "--gm");
    }
  });

  it("brief --gm --for: a view that names them by the shown-as adds nothing", async () => {
    const dir = await campaign();
    const t = await text(dir, "brief", "--gm", "--for", "wren");
    expect(t).toContain("- Here: a hooded pilgrim\n");
    expect(t).not.toContain("real name:");
  });

  it("the fight: its turn, order and sides", async () => {
    const dir = await campaign();
    await ok(
      dir,
      "fight",
      "start",
      "--side",
      "heroes:wren",
      "--side",
      "pilgrims:hooded-pilgrim,scarred-monk",
      "--order",
      "hooded-pilgrim,wren,scarred-monk",
    );
    const t = await text(dir, "fight", "--gm");
    expect(t).toContain("Round 1: a hooded pilgrim's turn.");
    expect(t).toContain(
      "Sides: pilgrims: a hooded pilgrim, Brother Cole; heroes: Wren",
    );
    expect(t).not.toContain("Sister Ide");
    const next = await text(dir, "fight", "turn", "--gm-reply");
    expect(next).toContain("Round 1: Wren's turn.");
  });

  it("the fight: its order, in fight --gm, a --gm-reply and the brief", async () => {
    const dir = await campaign();
    await ok(
      dir,
      "fight",
      "start",
      "wren",
      "hooded-pilgrim",
      "scarred-monk",
      "--order",
      "hooded-pilgrim,wren,scarred-monk",
    );
    const order = "Order: a hooded pilgrim, Wren, Brother Cole";
    expect(await text(dir, "fight", "--gm")).toContain(order);
    expect(await text(dir, "brief", "--gm")).toContain(`- ${order}`);
    const f = await data(dir, "fight", "--gm");
    expect(f.current).toMatchObject({
      name: "a hooded pilgrim",
      shownAs: "a hooded pilgrim",
    });
    expect(f.order[0]).toMatchObject({
      name: "a hooded pilgrim",
      shownAs: "a hooded pilgrim",
    });
    expect(f.order[1]).not.toHaveProperty("shownAs");
    expect(f.order[2]).not.toHaveProperty("shownAs");
    expect(await text(dir, "fight", "turn", "--gm-reply")).toContain(order);
  });

  it("a name the party learns shows as usual", async () => {
    const dir = await campaign();
    expect(await text(dir, "brief", "--gm")).toContain(
      "- Here: a hooded pilgrim [hooded-pilgrim]\n",
    );
    await ok(
      dir,
      "learn",
      "tamsin",
      "She gives her name",
      "--name",
      "hooded-pilgrim",
    );
    const t = await text(dir, "scene", "--gm");
    expect(t).toContain("Here: Sister Ide [hooded-pilgrim] (npc) —");
    expect(
      (await data(dir, "scene", "--gm")).scenes[0].present.find(
        (p: { id: string }) => p.id === "hooded-pilgrim",
      ),
    ).not.toHaveProperty("shownAs");
    expect(await text(dir, "brief", "--gm")).toContain(
      "- Here: Sister Ide [hooded-pilgrim]\n",
    );
  });

  it("no player view changes: the party's brief and scene are those of before (snapshot)", async () => {
    const dir = await campaign();
    const before = await partyViews(dir);
    await ok(
      dir,
      "fight",
      "start",
      "wren",
      "hooded-pilgrim",
      "--order",
      "hooded-pilgrim,wren",
    );
    const fighting = await partyViews(dir);
    await ok(dir, "fight", "end");
    await ok(dir, "move", "wren", "tamsin", "--to", "mossy-hollow");
    const hollow = await partyViews(dir);
    for (const v of [before, fighting, hollow]) {
      expect(v).not.toContain("real name:");
      expect(v).not.toContain("shownAs");
    }
    expect(before).toMatchSnapshot();
    expect(fighting).toMatchSnapshot();
    expect(hollow).toMatchSnapshot();
  });

  /** The GM's list views, text and --json, and the party's views: one transcript. */
  const gmAndPartyViews = async (dir: string) => {
    const out: string[] = [];
    for (const args of [
      ["brief", "--gm"],
      ["brief", "--gm", "--long"],
      ["brief", "--gm", "--for", "wren"],
      ["scene", "--gm"],
      ["fight", "--gm"],
      ["world", "--gm"],
      ["scene", "--gm", "--as", "wren"],
      ["brief"],
      ["scene"],
      ["scene", "--as", "wren"],
      ["fight"],
      ["world"],
    ])
      for (const json of [[], ["--json"]]) {
        const r = await bardoIn(dir, ...args, ...json);
        out.push(`$ bardo ${[...args, ...json].join(" ")}\n${r.stdout}`);
      }
    return out.join("\n");
  };

  it(
    "twin campaigns that differ only in a hidden real name give identical views, GM's and player's alike",
    async () => {
      const twin = async (real: string) => {
        const dir = copyExample();
        made.push(dir);
        await ok(
          dir,
          "add",
          "npc",
          real,
          "--id",
          "veiled-guest",
          "--shown-as",
          "a veiled guest",
          "--at",
          "lantern-inn",
        );
        await ok(
          dir,
          "add",
          "place",
          `${real}'s Rest`,
          "--id",
          "quiet-nook",
          "--shown-as",
          "a quiet nook",
          "--exit",
          "lantern-inn:10",
        );
        return dir;
      };
      // a fight's start is an event, and the brief's event lines are the GM's record of it, as
      // written (docs/perception.md): the fight's own views are what this compares
      const fight = (dir: string) =>
        ok(
          dir,
          "fight",
          "start",
          "wren",
          "veiled-guest",
          "--order",
          "veiled-guest,wren",
        );
      const fightViews = async (dir: string) =>
        (
          await Promise.all(
            [
              ["fight", "--gm"],
              ["fight", "--gm", "--json"],
              ["scene", "--gm"],
            ].map((args) => text(dir, ...args)),
          )
        ).join("\n");
      const a = await twin("Marrec Thole");
      const b = await twin("Odalys Venn");
      const before = await gmAndPartyViews(a);
      expect(before).toContain("a veiled guest");
      expect(before).not.toContain("Marrec");
      expect(before).toBe(await gmAndPartyViews(b));
      await fight(a);
      await fight(b);
      const fighting = await fightViews(a);
      expect(fighting).toContain("a veiled guest's turn");
      expect(fighting).not.toContain("Marrec");
      expect(fighting).toBe(await fightViews(b));
      // once the party learns the name, the real name shows, and only in the twin that learned it
      await ok(
        a,
        "learn",
        "wren",
        "He gives his name",
        "--name",
        "veiled-guest",
      );
      const after = await gmAndPartyViews(a);
      expect(after).toContain("Marrec Thole");
      expect(after).not.toBe(await gmAndPartyViews(b));
      expect(await text(a, "scene", "--gm")).toContain(
        "Marrec Thole [veiled-guest]",
      );
    },
    60_000 * SLOW,
  );

  it("a player scene names a known entity as it did: a name that holds another's secret reads as it always read (before/after of #260)", async () => {
    const dir = copyExample();
    made.push(dir);
    await ok(
      dir,
      "add",
      "npc",
      "Marcus Vale",
      "--id",
      "visitor",
      "--shown-as",
      "a gray visitor",
      "--at",
      "lantern-inn",
      "--secret",
      "ally=Hollis",
    );
    await ok(
      dir,
      "add",
      "thing",
      "Hollis Cup",
      "--id",
      "hcup",
      "--at",
      "lantern-inn",
    );
    const t = await text(dir, "scene");
    expect(t).toContain("Things: [hidden] Cup [hcup]");
    expect(t).toContain("Here: [hidden] (npc) — The innkeeper");
    const present = (await data(dir, "scene")).scenes[0].present;
    expect(present).toContainEqual(
      expect.objectContaining({ id: "[hidden]", name: "[hidden]" }),
    );
    expect(JSON.stringify(await data(dir, "scene"))).not.toContain("Marcus");
  });
});
