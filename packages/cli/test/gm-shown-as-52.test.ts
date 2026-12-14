// Issue #52: a --gm view writes, beside a name the party has not learned, the shown-as the party
// knows it by (`a hooded pilgrim (GM only, real name: Sister Ide)`, `shownAs` in --json), so the GM
// narrates by it. A name the party learned, or one with no shown-as, reads as before; no player
// view changes (the snapshot below was recorded by the build before #68, before this change).
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";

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

/** How a --gm view names what the party calls something else: the shown-as, then the real name marked. */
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
      `Here: ${gmName("Sister Ide [hooded-pilgrim]", "a hooded pilgrim")} (npc) — A pilgrim`,
    );
    expect(t).toContain(
      `Things: ${gmName("Clapper of Ardun [sacking-bundle]", "a sacking bundle")}`,
    );
    expect(t).toContain(
      `${gmName("Corvin Hollow [mossy-hollow]", "a mossy hollow")} (10 min)`,
    );
    // Wren learned the monk's name, so the party knows it; Hollis hides nothing
    expect(t).toContain("Here: Brother Cole [scarred-monk] (npc)\n");
    expect(t).toContain("Here: Hollis [hollis] (npc) —");
    expect(t.match(/GM only, real name: /g)).toHaveLength(3);

    const d = await data(dir, "scene", "--gm");
    const [s] = d.scenes;
    const byId = (list: { id: string }[], id: string) =>
      list.find((x) => x.id === id);
    expect(byId(s.present, "hooded-pilgrim")).toMatchObject({
      name: "Sister Ide",
      shownAs: "a hooded pilgrim",
    });
    expect(byId(s.things, "sacking-bundle")).toMatchObject({
      name: "Clapper of Ardun",
      shownAs: "a sacking bundle",
    });
    expect(byId(s.exits, "mossy-hollow")).toMatchObject({
      name: "Corvin Hollow",
      shownAs: "a mossy hollow",
    });
    expect(byId(s.present, "scarred-monk")).not.toHaveProperty("shownAs");
    expect(byId(s.present, "hollis")).not.toHaveProperty("shownAs");
    expect(s.place).not.toHaveProperty("shownAs");

    // where the party stands in a place it knows only by its shown-as, the place itself
    await ok(dir, "move", "wren", "tamsin", "--to", "mossy-hollow");
    expect(await text(dir, "scene", "--gm")).toContain(
      `== ${gmName("Corvin Hollow [mossy-hollow]", "a mossy hollow")} ==`,
    );
    expect((await data(dir, "scene", "--gm")).scenes[0].place).toMatchObject({
      name: "Corvin Hollow",
      shownAs: "a mossy hollow",
    });
    expect(await text(dir, "brief", "--gm")).toContain(
      `- Wren at ${gmName("Corvin Hollow", "a mossy hollow")}`,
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
      expect(t).toContain(
        `- Here: ${gmName("Sister Ide", "a hooded pilgrim")}\n`,
      );
      expect(t).toContain("- Here: Brother Cole\n");
      expect(t).toContain("- Here: Hollis\n");
      // every line that names her: the cap may leave any one of them out
      expect(t).toContain(
        `- ${gmName("Sister Ide", "a hooded pilgrim")}: grit 1`,
      );
      const lines = (await data(dir, ...args)).briefSections.flatMap(
        (s: { briefLines: string[] }) => s.briefLines,
      );
      expect(lines).toContain(
        `Here: ${gmName("Sister Ide", "a hooded pilgrim")}`,
      );
      expect(lines).toContain("Here: Brother Cole");
    }
  });

  it("brief --gm: no line the word cap keeps names them bare", async () => {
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
    // a long limit leaves room for short lines alone: at 380 words for none that names him
    for (const [words, kept] of [
      [340, 1],
      [380, 0],
    ] as const) {
      await ok(
        dir,
        "limits",
        "add",
        "line",
        Array(words).fill("hush").join(" "),
      );
      const named = (await text(dir, "brief", "--gm"))
        .split("\n")
        .filter((l) => l.includes("Brother Cole"));
      expect(named, `${words} words`).toHaveLength(kept);
      for (const l of named)
        expect(l).toContain(gmName("Brother Cole", "a cowled monk"));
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
    expect(t).toContain(
      `Round 1, turn: ${gmName("Sister Ide", "a hooded pilgrim")}.`,
    );
    expect(t).toContain(
      `Sides: pilgrims: ${gmName("Sister Ide", "a hooded pilgrim")}, Brother Cole; heroes: Wren`,
    );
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
    const order = `Order: ${gmName("Sister Ide", "a hooded pilgrim")}, Wren, Brother Cole`;
    expect(await text(dir, "fight", "--gm")).toContain(order);
    expect(await text(dir, "brief", "--gm")).toContain(`- ${order}`);
    const f = await data(dir, "fight", "--gm");
    expect(f.current).toMatchObject({
      name: "Sister Ide",
      shownAs: "a hooded pilgrim",
    });
    expect(f.order[0]).toMatchObject({
      name: "Sister Ide",
      shownAs: "a hooded pilgrim",
    });
    expect(f.order[1]).not.toHaveProperty("shownAs");
    expect(f.order[2]).not.toHaveProperty("shownAs");
    expect(await text(dir, "fight", "turn", "--gm-reply")).toContain(order);
  });

  it("a name the party learns is no longer annotated", async () => {
    const dir = await campaign();
    expect(await text(dir, "brief", "--gm")).toContain(
      `- Here: ${gmName("Sister Ide", "a hooded pilgrim")}\n`,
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
    expect(await text(dir, "brief", "--gm")).toContain("- Here: Sister Ide\n");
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
});
