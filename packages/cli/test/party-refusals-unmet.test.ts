// In the party's reply, a command that names an id the party has not met, found or heard of is
// refused exactly as one that names an id nothing has: the same exit code, text and --json, and
// nothing in the campaign changes. The commands here read the id after another check (a counter,
// a kind, a place, a purse) or succeeded where a miss is refused; `hidden-id-refusals-137` has
// the ones that were already read first. Only refusals are made alike: a command that succeeds on
// a hidden id (an exit from or to a secret place, a thing put there) succeeds, and shows the party
// nothing; `exit-remove-dangling-281` has the exits' twins. The GM's reply (--gm-reply, --gm) is not
// veiled.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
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
 * `hooded-pilgrim` (at the old mill), has not found the secret place `vault` or the `idol` in it,
 * and has not heard of the faction `cabal`. `stranger` stands in the party's room under a
 * shown-as. With `fight`, wren and tamsin are in a fight.
 */
const campaign = async (fight: boolean) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  const config = JSON.parse(readFileSync(join(dir, "bardo.json"), "utf8"));
  writeFileSync(
    join(dir, "bardo.json"),
    `${JSON.stringify({ ...config, modules: MODULES }, null, 2)}\n`,
  );
  const file = join(dir, "npcs", "hooded-pilgrim.md");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace("at: lantern-inn", "at: old-mill"),
  );
  writeFileSync(
    join(dir, "rules", "making.md"),
    "---\nbardo: creation\nid: making\nstats:\n  - grit: 2d6\ncounters:\n  - hp: 10\nassign: true\n---\n\nRoll 2d6 for grit.\n",
  );
  const setup = [
    ["check", "--accept"],
    ["add", "place", "Vault", "--id", "vault", "--gm"],
    ["add", "thing", "Idol", "--id", "idol", "--at", "vault"],
    ["add", "faction", "Guild", "--id", "guild"],
    ["add", "faction", "Cabal", "--id", "cabal", "--gm"],
    ["add", "thing", "Lamp", "--id", "lamp", "--at", "lantern-inn"],
    [
      "add",
      "npc",
      "Mara Vell",
      "--id",
      "stranger",
      "--shown-as",
      "a stranger",
      "--at",
      "lantern-inn",
    ],
    ["rules", "approve", "struggle"],
    ["clue", "add", "a scratch on the door", "--at", "lamp"],
    ["check", "--accept"],
    ...(fight ? [["fight", "start", "wren", "tamsin"]] : []),
  ];
  for (const args of setup) {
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

/** Every file of the campaign, by path (the lock aside): what a refused command must not touch. */
const files = (dir: string, at = ""): Record<string, string> =>
  Object.fromEntries(
    readdirSync(join(dir, at)).flatMap((name) => {
      const rel = at === "" ? name : `${at}/${name}`;
      if (rel === ".bardo/lock") return [];
      return statSync(join(dir, rel)).isDirectory()
        ? Object.entries(files(dir, rel))
        : [[rel, readFileSync(join(dir, rel), "utf8")]];
    }),
  );

const MISS = "nonesuch";

/** `@` is the id under test: a hidden one, or one that names nothing. */
const CASES: Readonly<Record<string, readonly string[]>> = {
  "hooded-pilgrim": [
    "counter @ zzz +1",
    "counter @ hp bogus",
    "condition @ add prone --for zz",
    "faction leave guild @",
    "faction join cabal @",
    "roll 2d6 --who wren --target @ --reason x",
    "fight start wren @",
    "fight start --side a:wren --side b:@",
    "buy @ bread --price 1",
    "buy @ bread",
    "sell @ bread --price 1",
    "create @ --assign grit=3",
    "add npc Zed --at @",
    "discover square --by @",
    "record x --who @ --at nonesuch2",
  ],
  idol: [
    "counter @ zzz +1",
    "counter @ hp bogus",
    "faction join guild @",
    "roll 2d6 --who @ --reason x",
    "roll 2d6 --who wren --target @ --reason x",
    "fight start wren @",
    "buy @ bread --price 1",
    "sell @ bread --price 1",
    "create @ --assign grit=3",
    "create ana Ana --at @ --by-rule making",
    "add npc Zed --at @",
    "exit square @ --minutes 5",
    "exit square @ --remove",
    "weather set rain --at @",
    "discover @",
    "discover square --by @",
    "clue found CLUE --by @",
    "move wren --to @",
    "travel wren --to @",
  ],
  vault: [
    "counter @ hp +1",
    "counter @ zzz +1",
    "condition @ add prone --for zz",
    "faction join guild @",
    "roll 2d6 --who @ --reason x",
    "roll 2d6 --who wren --target @ --reason x",
    "fight start wren @",
    "buy @ bread --price 1",
    "create @ --assign grit=3",
    "clue found CLUE --by @",
    "discover lantern-inn:@",
    "exit lantern-inn @ --remove",
    "exit lantern-inn @ --remove --both",
    "exit @ lantern-inn --remove",
    "discover @ --by nonesuch2",
    "record x --at @ --who nonesuch2",
    "record x --who nonesuch2 --at @",
  ],
  "old-mill": [
    "discover @",
    "move wren --to nonesuch2",
    "exit lantern-inn @ --remove",
    "exit lantern-inn @ --remove --both",
  ],
  cabal: [
    "faction join @ wren",
    "faction leave @ wren",
    "faction join @ nonesuch2",
  ],
};
/** A fight running: who joins or leaves it. */
const FIGHT_CASES: Readonly<Record<string, readonly string[]>> = {
  "hooded-pilgrim": ["fight join @", "fight leave @"],
  idol: ["fight join @", "fight leave @"],
  vault: ["fight join @", "fight leave @"],
};

describe("an id of a hidden thing is refused as an id that names nothing, and nothing changes", () => {
  let plain = "";
  let clue = "";
  let fighting = "";
  beforeAll(async () => {
    plain = await campaign(false);
    const list = await bardoIn(plain, "clue", "list", "--gm", "--json");
    clue = String(
      (list.json as unknown as { data: { clueList: { clueId: string }[] } })
        .data.clueList[0]?.clueId,
    );
    fighting = await campaign(true);
  }, 120_000 * SLOW);

  const table = (dir: () => string, cases: typeof CASES) => {
    for (const [hidden, lines] of Object.entries(cases))
      it(
        `${hidden}: the party's reply to ${lines.length} commands is a miss's`,
        async () => {
          for (const line of lines) {
            const before = files(dir());
            const m = await reply(
              dir(),
              line.replace("CLUE", clue).replace("@", MISS).split(" "),
            );
            const h = await reply(
              dir(),
              line.replace("CLUE", clue).replace("@", hidden).split(" "),
            );
            expect(m, line).toMatch(/^[1-5]\n/);
            expect(h, line).toBe(m);
            expect(files(dir()), line).toEqual(before);
          }
        },
        120_000 * SLOW,
      );
  };
  table(() => plain, CASES);
  table(() => fighting, FIGHT_CASES);

  it(
    "the GM's reply still reads the true refusal",
    async () => {
      const code = async (...args: string[]) => {
        const r = await bardoIn(plain, ...args, "--json");
        return r.json?.ok === false
          ? (r.json.error as { code: string }).code
          : "ok";
      };
      expect(await code("counter", "idol", "zzz", "+1", "--gm-reply")).toBe(
        "UNKNOWN_COUNTER",
      );
      expect(await code("faction", "leave", "guild", "hooded-pilgrim")).toBe(
        "UNKNOWN_ENTITY",
      );
      expect(
        await code("faction", "leave", "guild", "hooded-pilgrim", "--gm"),
      ).toBe("NOT_A_MEMBER");
      expect(await code("fight", "start", "wren", "idol", "--gm-reply")).toBe(
        "NOT_A_CHARACTER",
      );
      expect(await code("faction", "join", "cabal", "wren")).toBe(
        "UNKNOWN_FACTION",
      );
      expect(await code("faction", "join", "cabal", "wren", "--gm")).toBe("ok");
    },
    120_000 * SLOW,
  );

  it(
    "a clue found by an NPC the party has not met names the finder as the party sees them",
    async () => {
      const dir = await campaign(false);
      const id = (
        (await bardoIn(dir, "clue", "list", "--gm", "--json"))
          .json as unknown as {
          data: { clueList: { clueId: string }[] };
        }
      ).data.clueList[0]?.clueId;
      const r = await bardoIn(
        dir,
        ...["clue", "found", String(id), "--by", "hooded-pilgrim"],
      );
      const j = await bardoIn(
        dir,
        ...["clue", "found", String(id), "--by", "hooded-pilgrim", "--json"],
      );
      for (const out of [r.stdout, j.stdout, j.stderr, r.stderr])
        expect(out).not.toContain("hooded-pilgrim");
      expect(r.stdout).toContain("a hooded pilgrim");
      expect(j.json?.data).toMatchObject({ clueFinder: "a hooded pilgrim" });
    },
    120_000 * SLOW,
  );

  it(
    "a bare discover of a secret place is the find itself and succeeds, naming the place",
    async () => {
      const dir = await campaign(false);
      const r = await bardoIn(dir, "discover", "vault");
      expect(r.code).toBe(0);
      expect(r.stdout).toContain("The party found the secret place Vault.");
    },
    120_000 * SLOW,
  );

  it(
    "known limits: an id clash and a person in the party's room are read as they are",
    async () => {
      const dir = await campaign(false);
      for (const args of [
        [
          "table",
          "add",
          "secret-loot",
          "--name",
          "x",
          "--gm",
          "--entry",
          "a",
          "--entry",
          "b",
        ],
        ["clock", "add", "Doom", "4", "--id", "doom", "--gm"],
      ]) {
        const r = await bardoIn(dir, ...args);
        expect(r.code, args.join(" ") + r.stderr).toBe(0);
      }
      const err = async (...args: string[]) => {
        const r = await bardoIn(dir, ...args, "--json");
        return (r.json?.error as { code: string } | undefined)?.code ?? "ok";
      };
      // an id that is taken is refused as taken, a free one is made: no reply can hide that
      expect(
        await err(
          "table",
          "add",
          "secret-loot",
          "--name",
          "x",
          "--entry",
          "a",
          "--entry",
          "b",
        ),
      ).toBe("TABLE_EXISTS");
      expect(
        await err(
          "table",
          "add",
          "free-id",
          "--name",
          "x",
          "--entry",
          "a",
          "--entry",
          "b",
        ),
      ).toBe("ok");
      expect(await err("clock", "add", "Doom", "4", "--id", "doom")).toBe(
        "CLOCK_EXISTS",
      );
      expect(await err("clock", "add", "Doom", "4", "--id", "free")).toBe("ok");
      // a hidden NPC in the party's room is perceived, under its shown-as: its id is read as any
      // person the party sees, so what a refusal reads of the other arguments is its own
      expect(await err("pay", "wren", "stranger", "0", "mark")).toBe(
        "BAD_AMOUNT",
      );
      expect(await err("pay", "wren", MISS, "0", "mark")).toBe(
        "UNKNOWN_ENTITY",
      );
    },
    120_000 * SLOW,
  );
});
