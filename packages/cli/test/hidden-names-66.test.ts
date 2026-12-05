// Issue #66: the repros of a hidden name that is an ordinary word, part of another name or a name
// two entities share. No player view puts a disguise where the text did not mean that entity,
// and add and check warn the GM.
import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, tempDir } from "./helpers.ts";

const SALT = fileURLToPath(
  new URL("../../../examples/the-salt-road", import.meta.url),
);
const AT = "drosdraedale-0a114e";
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
type Warned = { code: string; path?: string }[];
const warned = async (dir: string, ...args: string[]) =>
  (
    ((await ok(dir, ...args, "--json")).json as { warnings?: Warned })
      .warnings ?? []
  ).map((w) => w.code);
const checkWarnings = async (dir: string) =>
  (
    (await ok(dir, "check", "--gm", "--json")).json as {
      data: { warnings: Warned };
    } | null
  )?.data.warnings
    .filter((w) => w.code.startsWith("HIDDEN_NAME"))
    .map((w) => `${w.code} ${w.path}`)
    .sort();

describe("hidden names the campaign also uses (issue #66)", () => {
  it("Will: the ordinary word never reads as the disguise, and check warns", async () => {
    const dir = salt();
    await ok(
      dir,
      "add",
      "npc",
      "Will",
      "--shown-as",
      "a grey stranger",
      "--at",
      "greyford-crossing",
    );
    await ok(dir, "record", "Oda says she will wait for the mule.");
    const h = (await ok(dir, "history", "-n", "1")).stdout;
    expect(h).toContain("Oda says she [hidden] wait for the mule.");
    expect(h).not.toContain("grey stranger");
    expect(await checkWarnings(dir)).toEqual([
      "HIDDEN_NAME_COMMON npcs/grey-stranger.md",
    ]);
  });
  it("Salt: the thing and the quest named salt never read as the disguise; add warns", async () => {
    const dir = salt();
    expect(
      await warned(
        dir,
        "add",
        "npc",
        "Salt",
        "--shown-as",
        "a cloaked rider",
        "--at",
        "aesvawick-55c253",
      ),
    ).toContain("HIDDEN_NAME_COMMON");
    for (const args of [
      ["quest", "list"],
      ["scene"],
      ["scene", "--as", "oda"],
      ["scene", "--as", "oda", "--json"],
    ])
      expect((await ok(dir, ...args)).stdout, args.join(" ")).not.toContain(
        "cloaked rider",
      );
    expect(await checkWarnings(dir)).toEqual([
      "HIDDEN_NAME_COMMON npcs/cloaked-rider.md",
    ]);
  });
  it("Inn: a known place's name and id that hold the name read as they are", async () => {
    const dir = salt();
    await ok(dir, "add", "place", "The Lantern Inn", "--exit", `${AT}:30`);
    await ok(dir, "exit", AT, "the-lantern-inn", "--minutes", "30");
    expect(
      await warned(
        dir,
        "add",
        "npc",
        "Inn",
        "--shown-as",
        "a barmaid",
        "--at",
        "aesvawick-55c253",
      ),
    ).toContain("HIDDEN_NAME_COMMON");
    await ok(dir, "record", "They rest at The Lantern Inn tonight.");
    const scene = (await ok(dir, "scene")).stdout;
    expect(scene).toContain("The Lantern Inn [the-lantern-inn]");
    const h = (await ok(dir, "history", "-n", "1")).stdout;
    expect(h).toContain("They rest at The Lantern Inn tonight.");
    expect(scene + h).not.toContain("barmaid");
  });
  it("Ide twice: neither disguise maps the name, even once one is learned; add and check warn", async () => {
    const dir = salt();
    await ok(dir, "add", "npc", "Ide", "--shown-as", "a hooded pilgrim");
    expect(
      await warned(dir, "add", "npc", "Ide", "--shown-as", "a beggar"),
    ).toContain("HIDDEN_NAME_SHARED");
    const learned = (
      await ok(
        dir,
        "learn",
        "oda",
        "She says her name is Ide.",
        "--name",
        "hooded-pilgrim",
      )
    ).stdout;
    expect(learned).toContain("She says her name is [hidden].");
    const scene = (await ok(dir, "scene", "--as", "oda")).stdout;
    expect(scene).toContain("She says her name is [hidden].");
    expect(learned + scene).not.toMatch(/name is a (beggar|hooded pilgrim)/);
    expect(await checkWarnings(dir)).toEqual([
      "HIDDEN_NAME_SHARED npcs/beggar.md",
      "HIDDEN_NAME_SHARED npcs/hooded-pilgrim.md",
    ]);
    // the party's check names neither file: that would tell two disguises share a name
    const party = (await ok(dir, "check", "--json")).stdout;
    expect(party).toContain('"code":"HIDDEN_NAME"');
    expect(party).not.toMatch(/HIDDEN_NAME_|beggar|pilgrim/);
  });
  it("Mara Vell: each word written as a name is hidden, and a recap naming one is refused", async () => {
    const dir = salt();
    await ok(dir, "add", "npc", "Mara Vell", "--shown-as", "a one-eyed guard");
    await ok(dir, "record", "Mara Vell nods; Mara waves; Vell grins.");
    expect((await ok(dir, "history", "-n", "1")).stdout).toContain(
      "a one-eyed guard nods; [hidden] waves; [hidden] grins.",
    );
    await ok(dir, "session", "start");
    const r = await bardoIn(
      dir,
      "session",
      "end",
      "--recap",
      "Mara met us.",
      "--json",
    );
    expect(r.json).toMatchObject({ error: { code: "RECAP_LEAK" } });
  });
  it("Tamsin Hale: a shown-as that holds a word of the name is refused", async () => {
    const dir = salt();
    const r = await bardoIn(
      dir,
      "add",
      "npc",
      "Tamsin Hale",
      "--shown-as",
      "a woman named Tamsin",
      "--json",
    );
    expect(r.json).toMatchObject({ error: { code: "SHOWN_AS_REVEALS_NAME" } });
  });
});
