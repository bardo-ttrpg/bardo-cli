// Issue #68, item 3: a refusal in the party's reply repeated what the GM typed, and the party's
// lens then hid it when it was a hidden name (shown as its shown-as) or a secret value ([hidden]),
// so the reply told a guess that hit from one that missed. A party refusal now quotes no value
// typed for an argument: it reads “…” and the argument. The sweep types, in every argument a
// refusal quotes, a hidden name, a secret value or key, and a word of the same shape that names
// nothing, and compares the party's whole replies (text, --json, exit code). The GM's replies
// (--gm-reply, a command typed with --gm, the --gm views) are pinned as they were before.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bardoBin, bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

/**
 * The example with every module on and Rook, an NPC the party has not met, shown as "a tall smith",
 * with a secret debt. Sister Ide (shown as "a hooded pilgrim") stands with the party and carries
 * "the cellar key", a secret.
 */
const campaign = async () => {
  const dir = copyExample();
  made.push(dir);
  const file = join(dir, "bardo.json");
  const config = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(
    file,
    `${JSON.stringify(
      {
        ...config,
        modules: [
          ...["world", "calendar", "combat", "factions", "players", "items"],
          ...["economy", "languages", "exploration", "oracle", "encounters"],
          ...["downtime", "puzzles"],
        ],
      },
      null,
      2,
    )}\n`,
  );
  const r = await bardoIn(
    dir,
    ...["add", "npc", "Rook", "--shown-as", "a tall smith", "--at", "old-mill"],
    ...["--secret", "debt=forty silver marks"],
  );
  expect(r.code, r.stderr).toBe(0);
  return dir;
};

/** Each kind of guess: what hits a hidden thing, and a word of the same shape that names nothing. */
const GUESSES: Readonly<Record<string, readonly [string, string]>> = {
  N: ["Rook", "Quorble"], // a hidden name of an NPC the party has not met
  S: ["Sister Ide", "Quorble Vant"], // a hidden name of one the party knows by shown-as
  V: ["the cellar key", "the quorble vant"], // a secret value
  n: ["rook", "quorble"], // the hidden name, as an id would be written
  v: ["the-cellar-key", "the-quorble-vant"], // the secret value, as an id would be written
};
/** The same for an `<entity>:<key>` argument (@pair): U is a secret value of the unmet NPC. */
const PAIRS: Readonly<Record<string, readonly [string, string]>> = {
  N: ["Rook:debt", "Quorble:debt"],
  S: ["Sister Ide:carries", "Quorble Vant:carries"],
  n: ["rook:debt", "quorble:debt"],
  V: ["hooded-pilgrim:the cellar key", "hooded-pilgrim:the quorble vant"],
  U: ["tall-smith:forty silver marks", "tall-smith:forty quorble vants"],
};

/**
 * Every command and argument (@) whose refusal quotes what was typed, as a survey of every
 * command's arguments found them on main, with the guesses that are refused there (a guess that
 * is not, such as a key with a space, is refused for its shape alone). `guide` and `hide` are left
 * out: neither is a party view (the guide reads no campaign, hide is the GM's alone).
 */
const CASES: readonly string[] = [
  "learn @ x | NSVnv",
  "learn wren --secret @pair | NSnVU",
  "learn wren --believes @pair=1 | NSnVU",
  "tell @ tamsin --about hollis | NSVnv",
  "distrust wren @ | NSVnv",
  "give brass-key --into @ | NSVnv",
  "move wren --to @ | NSVnv",
  "travel wren --to square --by @ | NSVnv",
  "roll 2d6 --who @ | NSVnv",
  "roll --check @ --who wren | NSVnv",
  "record x --at @ | NSVnv",
  "set hooded-pilgrim @=1 | SV",
  "set hooded-pilgrim --reveal @ | NSVnv",
  "counter wren hp @ | NSVnv",
  "condition wren remove @ | SV",
  "equip @ brass-key | NSVnv",
  "thing @ | NSVnv",
  "pay wren @ 1 sp | NSVnv",
  "buy wren @ --price 1 | NSVnv",
  "sell wren @ --price 1 | NSVnv",
  "bond wren hollis @ | NSVnv",
  "faction join @ wren | NSVnv",
  "clock add x 4 --thread @ | NSVnv",
  "clock remove @ | NSVnv",
  "quest step @ x | NSVnv",
  "quest close @ --done | NSVnv",
  "thread add x --quest @ | NSVnv",
  "thread show @ | NSVnv",
  "clue add x --at @ | NSVnv",
  "history --as @ | NSVnv",
  "fight join @ | NSVnv",
  "table roll @ --who wren | NSVnv",
  "handout @ x | NSVnv",
  "lang @ x | NSVnv",
  "discover square --by @ | NSVnv",
  "exit lantern-inn square --kind @ | NSVnv",
  "weather --at @ | NSVnv",
  "time schedule --cancel @ | NSVnv",
  "puzzle show @ | NSVnv",
  "puzzle attempt @ x --by wren | NSVnv",
  "puzzle add pz x --solution y --clue @ | NSVnv",
  "downtime @ rest --for 1d | NSVnv",
  "item roll @ | NSVnv",
  "create wren --by-rule @ | NSVnv",
  "add npc x --id @ | NSV",
  "limits remove @ | NSVnv",
  "name --at @ | NSVnv",
  "learn wren x --from @ | NSVnv",
  "learn wren --quest @ | NSVnv",
  "learn wren --believes hollis:mood=@ | NSVnv",
  "tell wren @ --about hollis | NSVnv",
  "tell wren tamsin --about hollis --in @ | NSVnv",
  "give @ --to tamsin | NSVnv",
  "give brass-key --out-of @ | NSVnv",
  "travel @ --to square | NSVnv",
  "route @ --to square | NSVnv",
  "roll 2d6 --vs @ --who wren | NSVnv",
  "roll @ | NSVnv",
  "record x --in @ | NSVnv",
  "counter @ hp -1 | NSVnv",
  "condition @ add tired | NSVnv",
  "xp @ 1 | NSVnv",
  "equip wren @ | NSVnv",
  "purse @ | NSVnv",
  "pay wren tamsin 1 @ | NSVnv",
  "buy wren bread --at @ | NSVnv",
  "bond @ | NSVnv",
  "profile @ | NSVnv",
  "clock add x 4 --quest @ | NSVnv",
  "clock tick @ | NSVnv",
  "quest add x --kind side --giver @ | NSVnv",
  "quest clue @ x | NSVnv",
  "quest show @ | NSVnv",
  "thread close @ | NSVnv",
  "clue add x --points-to @ | NSVnv",
  "clue found @ --by wren | NSVnv",
  "search x --for @ | NSVnv",
  "fight leave @ | NSVnv",
  "table show @ | NSVnv",
  "player add Ann --plays @ | NSVnv",
  "exit @ square | NSVnv",
  "weather set @ | NSVnv",
  "time advance --until @ | NSVnv",
  "world routine @ --home square | NSVnv",
  "puzzle reveal @ | NSVnv",
  "puzzle solve @ | NSVnv",
  "puzzle add pz x --solution y --at @ | NSVnv",
  "downtime wren @ --for 1d | NSVnv",
  "item roll loot --to @ | NSVnv",
  "overrule @ --reason x | NSVnv",
  "add thing x --at @ | NSVnv",
  "rules approve @ | NSVnv",
  "setup answer @ x | NSVnv",
  "name --status @ | NSVnv",
  "learn wren --name @ | NSVnv",
  "learn wren --condition @pair | NSnVU",
  "learn wren --forget @ | NSVnv",
  "tell wren tamsin --about @ | NSVnv",
  "distrust @ hollis | NSVnv",
  "give brass-key --to @ | NSVnv",
  "move @ --to square | NSVnv",
  "travel wren --to @ | NSVnv",
  "route wren --to @ | NSVnv",
  "roll 2d6 --target @ --who wren | NSVnv",
  "record x --who @ | NSVnv",
  "set @ mood=calm | NSVnv",
  "set hooded-pilgrim --unset @ | SV",
  "counter wren @ -1 | NSVnv",
  "advance @ | NSVnv",
  "unequip wren @ | NSVnv",
  "pay @ tamsin 1 sp | NSVnv",
  "buy @ bread --price 1 | NSVnv",
  "buy wren bread --price 1 --in @ | NSVnv",
  "bond wren @ friendly | NSVnv",
  "faction show @ | NSVnv",
  "clock add x 4 --faction @ | NSVnv",
  "clock show @ | NSVnv",
  "quest add x --kind personal --owner @ | NSVnv",
  "quest deadline q0 x --in 1d --at @ | NSVnv",
  "thread add x --about @ | NSVnv",
  "thread reopen @ | NSVnv",
  "clue add x --points-to @pair | NSnVU",
  "scene --as @ | NSVnv",
  "fight start wren @ | NSVnv",
  "table roll @ | NSVnv",
  "oracle x --odds @ | NSVnv",
  "player remove @ | NSVnv",
  "discover @ | NSVnv",
  "exit lantern-inn @ --minutes 5 | NSVnv",
  "weather set rain --at @ | NSVnv",
  "time schedule x --in 1h --at @ | NSVnv",
  "world npc @ | NSVnv",
  "puzzle hint add @ x | NSVnv",
  "puzzle add pz x --solution y --quest @ --step 1 | NSVnv",
  "encounter roll --at @ | NSVnv",
  "downtime wren rest --for 1d --with @ | NSVnv",
  "market @ | NSVnv",
  "create @ | NSVnv",
  "rules show @ | NSVnv",
  "name --people @ | NSVnv",
  "module on @ | NSVnv",
];

const fill = (args: string, guess: string) =>
  args.split(" ").map((a) => a.replace("@pair", guess).replace("@", guess));

/** The party's whole reply: what it prints, and its exit code. */
const reply = async (dir: string, args: readonly string[]) => {
  const r = await bardoIn(dir, ...args);
  return `${r.code}\n${r.stdout}${r.stderr}`;
};

describe("a party refusal never repeats what was typed (issue #68, item 3)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await campaign();
  }, 60_000 * SLOW);

  it(
    "a guess that hits a hidden name, a secret value or key reads exactly as one that names nothing, in every argument, text and --json",
    async () => {
      const differ: string[] = [];
      let compared = 0;
      for (const line of CASES) {
        const [args = "", kinds = ""] = line.split(" | ");
        const table = args.includes("@pair") ? PAIRS : GUESSES;
        for (const kind of kinds) {
          const [hit = "", miss = ""] = table[kind] ?? [];
          for (const json of [[], ["--json"]]) {
            const m = await reply(dir, [...fill(args, miss), ...json]);
            const h = await reply(dir, [...fill(args, hit), ...json]);
            // every case refuses: a refusal commits nothing, so the campaign stays as it was
            expect(m, `${args} ${kind}`).toMatch(/^[1-5]\n/);
            compared++;
            if (h !== m)
              differ.push(
                `${fill(args, hit).join(" ")} ${json}\n${h}\nmiss:\n${m}`,
              );
          }
        }
      }
      expect(differ).toEqual([]);
      expect(compared).toBeGreaterThan(500);
    },
    600_000 * SLOW,
  );
});

describe("the issue's three examples (issue #68, item 3)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await campaign();
  }, 60_000 * SLOW);
  const party = (args: string[]) => {
    const text = bardoBin(dir, args);
    const json = bardoBin(dir, [...args, "--json"]);
    return { code: text.code, text: text.stderr, error: json.json?.error };
  };
  it("learn <hidden name>: the shown-as no longer confirms it", () => {
    const hit = party(["learn", "Rook", "x"]);
    expect(hit).toEqual({
      code: 2,
      text: "error UNKNOWN_ENTITY: No character or NPC has the id “…” (<who>).\nhint: --gm-reply gives the whole reply.\n",
      error: {
        code: "UNKNOWN_ENTITY",
        message: "No character or NPC has the id “…” (<who>).",
        hint: "--gm-reply gives the whole reply.",
      },
    });
    expect(party(["learn", "Quorble", "x"])).toEqual(hit);
  });
  it("learn --secret <entity>:<secret value>: [hidden] no longer confirms it", () => {
    const hit = party([
      "learn",
      "wren",
      "x",
      "--secret",
      "hooded-pilgrim:the cellar key",
    ]);
    expect(hit).toEqual({
      code: 2,
      text: "error UNKNOWN_SECRET: “…” (--secret) has no secret “…” (--secret).\nhint: --gm-reply gives the whole reply.\n",
      error: {
        code: "UNKNOWN_SECRET",
        message: "“…” (--secret) has no secret “…” (--secret).",
        hint: "--gm-reply gives the whole reply.",
      },
    });
    expect(
      party([
        "learn",
        "wren",
        "x",
        "--secret",
        "hooded-pilgrim:the quorble vant",
      ]),
    ).toEqual(hit);
  });
  it("set <id> <secret key>=<value>: the refusal names no key", () => {
    expect(party(["set", "tall-smith", "debt=1"])).toEqual({
      code: 1,
      text: "error USAGE: “…” (<key=value>) is a secret fact of tall-smith: change it with --secret, or open it with --reveal ….\nhint: --gm-reply gives the whole reply.\n",
      error: {
        code: "USAGE",
        message:
          "“…” (<key=value>) is a secret fact of tall-smith: change it with --secret, or open it with --reveal ….",
        hint: "--gm-reply gives the whole reply.",
      },
    });
  });
});

describe("the GM's replies are as before (issue #68, item 3)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await campaign();
  }, 60_000 * SLOW);
  // [the command, the flag that makes it the GM's, the GM's error as main gave it]
  const GM: readonly (readonly [string[], string, Record<string, unknown>])[] =
    [
      [
        ["learn", "Rook", "x"],
        "--gm-reply",
        // learn's --gm-reply is still seen through the party's lens, as before
        {
          code: "UNKNOWN_ENTITY",
          message: "No character or NPC has the id “a tall smith”.",
          hint: null,
        },
      ],
      [
        ["give", "Rook", "--to", "wren"],
        "--gm-reply",
        {
          code: "UNKNOWN_ENTITY",
          message: "Nothing has the id “Rook”.",
          hint: null,
        },
      ],
      [
        ["roll", "2d6", "--who", "Rook"],
        "--gm-reply",
        {
          code: "UNKNOWN_ENTITY",
          message: "No character or NPC has the id “Rook”.",
          hint: null,
        },
      ],
      [
        ["set", "tall-smith", "debt=1"],
        "--gm-reply",
        {
          code: "USAGE",
          message:
            "“debt” is a secret fact of tall-smith: change it with --secret, or open it with --reveal debt.",
          hint: null,
        },
      ],
      [
        ["move", "Rook", "--to", "square"],
        "--gm-reply",
        {
          code: "UNKNOWN_ENTITY",
          message: "No character or NPC has the id “Rook”.",
          hint: null,
        },
      ],
      [
        ["counter", "wren", "quorble", "-1"],
        "--gm-reply",
        {
          code: "UNKNOWN_COUNTER",
          message: "wren has no counter “quorble”.",
          hint: "Set it first: bardo counter wren quorble =<value>.",
        },
      ],
      [
        ["tell", "wren", "tamsin", "--about", "Rook"],
        "--gm-reply",
        {
          code: "UNKNOWN_ENTITY",
          message: "Nothing has the id “a tall smith”.",
          hint: "--about takes an entity, a quest or a progress clock.",
        },
      ],
      [
        ["quest", "show", "Rook"],
        "--gm",
        {
          code: "UNKNOWN_QUEST",
          message: "No quest has the id “Rook”.",
          hint: "bardo quest list shows the quests.",
        },
      ],
      [
        ["thread", "add", "x", "--about", "Rook"],
        "--gm",
        {
          code: "UNKNOWN_ENTITY",
          message: "Nothing has the id “a tall smith”.",
          hint: null,
        },
      ],
    ];
  it("--gm-reply and --gm give the whole refusal, word for word as before; the party's leaves the value out", () => {
    for (const [args, flag, error] of GM) {
      const what = [...args, flag].join(" ");
      const gm = bardoBin(dir, [...args, flag]);
      expect(gm.stderr, what).toBe(
        `error ${error.code}: ${error.message}\n${error.hint === null ? "" : `hint: ${error.hint}\n`}`,
      );
      expect(bardoBin(dir, [...args, flag, "--json"]).json, what).toEqual({
        ok: false,
        error,
      });
      const party = bardoBin(dir, [...args, "--json"]).json?.error as {
        message: string;
      };
      expect(party.message, args.join(" ")).toContain("“…” (");
      expect(party.message, args.join(" ")).not.toMatch(
        /rook|tall smith|quorble/i,
      );
    }
  });
});
