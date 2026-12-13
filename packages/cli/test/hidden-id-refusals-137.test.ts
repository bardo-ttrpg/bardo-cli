// Issue #137, class 2: in the party's reply, an id that names a hidden thing (an NPC the party has
// not met, a secret place, a thing it does not know of, a GM-only table, a teller it has not met)
// is refused exactly as an id that names nothing: the same exit code, text and --json. The GM's
// reply (--gm-reply, or --gm on a read) still gets the specific refusal. What succeeds with a
// hidden id (a `learn`, `set` or `bond` change that the party did not see) is left as it is: the
// guide has the GM run those without a flag, and their reply shows the party nothing but the clock.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

const MODULES = [
  ...["world", "calendar", "combat", "factions", "players", "items"],
  ...["economy", "languages", "exploration", "oracle", "encounters"],
  ...["downtime", "puzzles"],
];

/**
 * The example with every module on, where the party (wren and tamsin, at the inn) has not met
 * `hooded-pilgrim` (shown as "a hooded pilgrim", now at the old mill), has not found the secret
 * place `vault` or the `idol` in it, and cannot see the GM-only table `secret-loot`. Wren was
 * told something by the pilgrim.
 */
const campaign = async (pad = 0) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  const config = JSON.parse(readFileSync(join(dir, "bardo.json"), "utf8"));
  writeFileSync(
    join(dir, "bardo.json"),
    `${JSON.stringify({ ...config, modules: MODULES }, null, 2)}\n`,
  );
  const file = join(dir, "npcs", "hooded-pilgrim.md");
  const text = readFileSync(file, "utf8").replace(
    "at: lantern-inn",
    "at: old-mill",
  );
  writeFileSync(
    file,
    pad === 0 ? text : `${text}\n${"y".repeat(pad - text.length - 2)}\n`,
  );
  for (const args of [
    ["check", "--accept"],
    ["add", "place", "Vault", "--id", "vault", "--gm"],
    ["add", "thing", "Idol", "--id", "idol", "--at", "vault"],
    [
      "table",
      "add",
      "secret-loot",
      "--name",
      "Secret loot",
      "--gm",
      "--entry",
      "a gem",
      "--entry",
      "a coin",
    ],
    ["table", "add", "loot", "--from", "starter:items-gear"],
    ["add", "thing", "Lamp", "--id", "lamp", "--at", "lantern-inn"],
    ["learn", "wren", "the bell is cracked", "--from", "hooded-pilgrim"],
  ]) {
    const r = await bardoIn(dir, ...args);
    expect(r.code, args.join(" ") + r.stdout + r.stderr).toBe(0);
  }
  return dir;
};

/** The whole reply: exit code, stdout, stderr and the --json line. */
const reply = async (dir: string, args: readonly string[]) => {
  const out: string[] = [];
  for (const json of [[], ["--json"]]) {
    const r = await bardoIn(dir, ...args, ...json);
    out.push(`${r.code}\n${r.stdout}\n${r.stderr}`);
  }
  return out.join("\n--json--\n");
};

const LONG = "y".repeat(600);

/** `@` is the id under test: a hidden one, or one that names nothing. */
const CASES: Readonly<Record<string, readonly string[]>> = {
  "hooded-pilgrim": [
    "give @ --to tamsin",
    "give lamp --into @",
    "give lamp --out-of @",
    "bond @",
    "pay wren @ 1 mark",
    "pay @ wren 1 mark",
    "profile @",
    "record x --at @",
    "tell @ tamsin --about hollis",
    "tell wren @ --about hollis",
    "world routine @",
    "equip @ lamp",
    "equip wren @",
    "distrust wren @",
    "world routine @ --resume",
    "world routine @ --home square --slot garbage",
    "world routine @ --resume --home square",
    // a refusal of what else was typed, read once the id is found, is the miss's too
    "pay wren @ 0 mark",
    "pay wren @ 1 zzz",
    `pay @ wren 1 mark --reason ${LONG}`,
    `tell @ tamsin --about hollis --reason ${LONG}`,
    `learn @ ${LONG}`,
    "bond wren @ bogus",
    "bond @ wren bogus",
    `bond wren @ friendly --note ${LONG}`,
    "set @ a=",
    `set @ k=v --reason ${LONG}`,
    "give @ --to tamsin --force",
  ],
  vault: [
    "give @ --to tamsin",
    "learn @ x",
    "profile @",
    "bond @",
    "pay wren @ 1 mark",
    "pay @ wren 1 mark",
    "equip @ lamp",
    "pay wren @ 0 mark",
    "set @ a=",
  ],
  idol: [
    "give @ --to tamsin",
    "learn @ x",
    "equip wren @",
    "equip @ lamp",
    "pay wren @ 1 mark",
    "pay @ wren 1 mark",
    "item roll loot --to @",
    "record x --at @",
    "give @ --to tamsin --force",
    "pay @ wren 0 mark",
    "set @ a=",
  ],
  "secret-loot": [
    "table roll @ --who wren --reason x",
    "table roll @",
    "table show @",
    "item roll @ --to wren",
  ],
};
const MISS = "nonesuch";

describe("an id of a hidden thing is refused as an id that names nothing (issue #137)", () => {
  let dir = "";
  let big = "";
  beforeAll(async () => {
    dir = await campaign();
    big = await campaign(65_500);
  }, 120_000 * SLOW);

  for (const [hidden, lines] of Object.entries(CASES))
    it(
      `${hidden}: the party's reply to ${lines.length} commands is a miss's`,
      async () => {
        for (const line of lines) {
          const m = await reply(dir, line.replace("@", MISS).split(" "));
          const h = await reply(dir, line.replace("@", hidden).split(" "));
          expect(m, line).toMatch(/^[1-5]\n/);
          expect(h, line).toBe(m);
        }
      },
      120_000 * SLOW,
    );

  it(
    "a change that would make an unmet NPC's file too large reads as an id nothing has",
    async () => {
      const goal = "z".repeat(300);
      for (const args of [
        ["profile", "@", "--goal", goal],
        [
          "set",
          "@",
          "a=zzz",
          ..."bcdef".split("").map((k) => `${k}=${"z".repeat(150)}`),
        ],
      ]) {
        const at = (id: string) => args.map((a) => (a === "@" ? id : a));
        const m = await reply(big, at(MISS));
        expect(await reply(big, at("hooded-pilgrim"))).toBe(m);
        expect(m).not.toContain("TOO_LARGE");
        const gm = await bardoIn(big, ...at("hooded-pilgrim"), "--gm-reply");
        expect(gm.stderr + gm.stdout).toContain("TOO_LARGE");
      }
    },
    120_000 * SLOW,
  );

  it(
    "a bond read toward a hidden thing names what was typed, as a read toward an id nothing has does",
    async () => {
      // a read that succeeds echoes the id typed (a documented limit): the twins agree once it is
      // written as X, and the hidden thing's own name is nowhere
      for (const hidden of ["hooded-pilgrim", "vault", "idol"]) {
        const as = (r: string, id: string) => r.replaceAll(id, "X");
        const m = as(await reply(dir, ["bond", "wren", MISS]), MISS);
        const h = as(await reply(dir, ["bond", "wren", hidden]), hidden);
        expect(h, hidden).toBe(m);
        expect(h).not.toMatch(/Vault|Idol|Sister Ide|hooded pilgrim/i);
      }
    },
    120_000 * SLOW,
  );

  it(
    "the GM's reply keeps the specific refusal",
    async () => {
      const code = async (...args: string[]) => {
        const r = await bardoIn(dir, ...args, "--json");
        return r.json?.ok === false
          ? (r.json.error as { code: string }).code
          : "ok";
      };
      expect(
        await code("give", "hooded-pilgrim", "--to", "tamsin", "--gm-reply"),
      ).toBe("USAGE");
      expect(
        await code(
          "tell",
          "hooded-pilgrim",
          "tamsin",
          "--about",
          "hollis",
          "--gm-reply",
        ),
      ).toBe("NOT_TOGETHER");
      expect(
        await code("pay", "wren", "hooded-pilgrim", "1", "mark", "--gm-reply"),
      ).toBe("NOT_TOGETHER");
      expect(await code("learn", "vault", "x", "--gm-reply")).toBe(
        "NOT_A_CHARACTER",
      );
      expect(await code("profile", "hooded-pilgrim")).toBe("UNKNOWN_ENTITY");
      expect(await code("profile", "hooded-pilgrim", "--gm")).toBe("ok");
      expect(await code("bond", "hooded-pilgrim", "--gm")).toBe("ok");
      expect(
        await code("distrust", "wren", "hooded-pilgrim", "--gm-reply"),
      ).toBe("ok");
      expect(await code("table", "show", "secret-loot", "--gm")).toBe("ok");
      expect(
        await code("pay", "wren", "vault", "1", "mark", "--gm-reply"),
      ).toBe("USAGE");
      expect(await code("bond", "wren", "vault", "--gm")).toBe("ok");
      const gmBond = await bardoIn(dir, "bond", "wren", "vault", "--gm");
      expect(gmBond.stdout).toContain("Vault");
    },
    120_000 * SLOW,
  );
});
