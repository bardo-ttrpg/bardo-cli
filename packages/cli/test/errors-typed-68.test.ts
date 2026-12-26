// Issue #68, item 3: a refusal in the party's reply repeated what the GM typed, and the party's
// lens then hid it when it was a hidden name (shown as its shown-as) or a secret value ([hidden]),
// so the reply told a guess that hit from one that missed. A party refusal now repeats nothing
// typed: what shares a word with it reads “…” and the argument. The sweep types, in every argument
// a refusal quotes, a hidden name, a secret value or key, and a word of the same shape that names
// nothing, and compares the party's whole replies (text, --json, exit code); the property does the
// same for values built of several words and marks. The GM's unlensed replies are pinned.
import {
  cpSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emission } from "../src/boundary.ts";
import { command } from "../src/commands.ts";
import { invocationOf } from "../src/typed.ts";
import {
  bardoBin,
  bardoIn,
  bardoInAfter,
  cleanup,
  copyExample,
  tempDir,
} from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

/**
 * The example with every module on and Rook, an NPC the party has not met, shown as "a tall smith",
 * with a secret debt. Sister Ide (shown as "a hooded pilgrim") stands with the party and carries
 * "the cellar key", a secret; Hollis's secret poison is nightshade.
 */
const campaign = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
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
  for (const args of [
    ...[
      ["add", "npc", "Rook", "--shown-as", "a tall smith", "--at", "old-mill"],
    ],
    ["set", "tall-smith", "--secret", "debt=forty silver marks", "--gm"],
    ["set", "hollis", "--secret", "poison=nightshade", "--gm"],
    ["add", "thing", "Lamp", "--id", "lamp", "--at", "lantern-inn"],
  ]) {
    const r = await bardoIn(dir, ...args);
    expect(r.code, r.stdout + r.stderr).toBe(0);
  }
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
 * command's arguments found them on main, with the guesses the party's lens alone would tell from
 * a miss there (the sweep checks that it would). `guide` and `hide` are left
 * out: neither is a party view (the guide reads no campaign, hide is the GM's alone).
 */
const CASES: readonly string[] = [
  "learn @ x | NSVn",
  "learn wren x --secret @pair | NSnVU",
  "learn wren x --believes @pair=1 | NSnVU",
  "tell @ tamsin --about hollis | NSVn",
  "distrust wren @ | NSVn",
  "give lamp --into @ | NSVn",
  "move wren --to @ | NSVn",
  "travel wren --to square --by @ | NSVn",
  "roll 2d6 --who @ | NSVn",
  "roll --check @ --who wren | NSVn",
  "record x --at @ | NSVn",
  "set hooded-pilgrim @=1 | SV",
  "set hooded-pilgrim --reveal @ | NSVn",
  "equip @ brass-key | NSVn",
  "thing @ | NSVn",
  "pay wren @ 1 sp | NSVn",
  "sell wren @ --price 1 | NSVn",
  "faction join @ wren | NSVn",
  "clock add x 4 --thread @ | NSVn",
  "clock remove @ | NSVn",
  "quest step @ x | NSVn",
  "quest close @ --done | NSVn",
  "thread add x --quest @ | NSVn",
  "thread show @ | NSVn",
  "clue add x --at @ | NSVn",
  "table roll @ --who wren | NSVn",
  "handout @ x | NSVn",
  "discover square --by @ | NSVn",
  "exit lantern-inn square --kind @ | NSVn",
  "time schedule --cancel @ | NSVn",
  "puzzle show @ | NSVn",
  "puzzle attempt @ x --by wren | NSVn",
  "puzzle add pz x --solution y --clue @ | NSVn",
  "downtime @ rest --for 1d | NSVn",
  "add npc x --id @ | NSV",
  "limits remove @ | NSVn",
  "learn wren x --from @ | NSVn",
  "learn wren x --quest @ | NSVn",
  "tell wren @ --about hollis | NSVn",
  "tell wren tamsin --about hollis --in @ | NSVn",
  "give @ --to tamsin | NSVn",
  "give lamp --out-of @ | NSVn",
  "travel @ --to square | NSVn",
  "record x --in @ | NSVn",
  "counter @ hp -1 | NSVn",
  "condition @ add tired | NSVn",
  "equip wren @ | NSVn",
  "purse @ | NSVn",
  "pay wren tamsin 1 @ | NSVn",
  "buy wren bread --at @ | NSVn",
  "bond @ | NSVn",
  "profile @ | NSVn",
  "clock add x 4 --quest @ | NSVn",
  "clock tick @ | NSVn",
  "quest clue @ x | NSVn",
  "quest show @ | NSVn",
  "thread close @ | NSVn",
  "clue add x --points-to @ | n",
  "clue found @ --by wren | NSVn",
  "table show @ | NSVn",
  "player add Ann --plays @ | NSVn",
  "exit @ square | NSVn",
  "weather set @ | NSVn",
  "time advance --until @ | NSVn",
  "world routine @ --home square | NSVn",
  "puzzle reveal @ | NSVn",
  "puzzle solve @ | NSVn",
  "puzzle add pz x --solution y --at @ | NSVn",
  "downtime wren @ --for 1d | NSVn",
  "item roll loot --to @ | NSVn",
  "add thing x --at @ | NSVn",
  "rules approve @ | NSVn",
  "setup answer @ x | NSVn",
  "learn wren x --name @ | NSVn",
  "learn wren x --condition @pair | NSn",
  "learn wren --forget @ | NSVn",
  "tell wren tamsin --about @ | NSVn",
  "distrust @ hollis | NSVn",
  "give lamp --to @ | NSVn",
  "move @ --to square | NSVn",
  "travel wren --to @ | NSVn",
  "route wren --to @ | NSVn",
  "roll 2d6 --target @ --who wren | NSVn",
  "record x --who @ | NSVn",
  "set @ mood=calm | NSVn",
  "set hooded-pilgrim --unset @ | SV",
  "counter wren @ -1 | NSVn",
  "unequip wren @ | NSVn",
  "pay @ tamsin 1 sp | NSVn",
  "buy @ bread --price 1 | NSVn",
  "buy wren bread --price 1 --in @ | NSVn",
  "bond wren @ friendly | NSVn",
  "faction show @ | NSVn",
  "clock add x 4 --faction @ | NSVn",
  "clock show @ | NSVn",
  "quest deadline q0 x --in 1d --at @ | NSVn",
  "thread add x --about @ | NSVn",
  "thread reopen @ | NSVn",
  "fight start wren @ | NSVn",
  "table roll @ | NSVn",
  "player remove @ | NSVn",
  "discover @ | NSVn",
  "exit lantern-inn @ --minutes 5 | NSVn",
  "weather set rain --at @ | NSVn",
  "time schedule x --in 1h --at @ | NSVn",
  "puzzle hint add @ x | NSVn",
  "puzzle add pz x --solution y --quest @ --step 1 | NSVn",
  "encounter roll --at @ | NSVn",
  "downtime wren rest --for 1d --with @ | NSVn",
  "market @ | NSVn",
  "create @ | NSVn",
  "rules show @ | NSVn",
  "module on @ | NSVn",
  "map --svg @ | NSVn",
];

const fill = (args: string, guess: string) =>
  args.split(" ").map((a) => a.replace("@pair", guess).replace("@", guess));

/**
 * The party's whole reply: what it prints, and its exit code. A command line the parser refuses
 * throws in this process (the CLI's presenter is main.ts's): such lines read alike.
 */
const reply = async (dir: string, args: readonly string[]) => {
  const r = await bardoIn(dir, ...args).catch(() => null);
  return r === null
    ? "9\nthe parser refused it"
    : `${r.code}\n${r.stdout}${r.stderr}`;
};
/** The same reply without the rule: the boundary is told nothing was typed, as on main. */
const unruled = async (dir: string, args: readonly string[]) => {
  const r = await bardoInAfter(
    () =>
      emission.invoked(() => ({
        typed: [],
        gmReply: false,
        commands: new Set(),
        command: "",
      })),
    dir,
    ...args,
  ).catch(() => null);
  return r === null
    ? "9\nthe parser refused it"
    : `${r.code}\n${r.stdout}${r.stderr}`;
};
/** What the party's lens writes for a hidden thing: a shown-as, or [hidden]. */
const MASKED = /\[hidden\]|a tall smith|a hooded pilgrim/gi;
const masks = (out: string) => out.match(MASKED)?.length ?? 0;

describe("a party refusal never repeats what was typed (issue #68, item 3)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await campaign();
  }, 60_000 * SLOW);

  it(
    "a guess that hits a hidden name, a secret value or key reads exactly as one that names nothing, in every argument, text and --json",
    async () => {
      const differ: string[] = [];
      const vacuous: string[] = [];
      let compared = 0;
      for (const line of CASES) {
        const [args = "", kinds = ""] = line.split(" | ");
        const table = args.includes("@pair") ? PAIRS : GUESSES;
        for (const kind of kinds) {
          const [hit = "", miss = ""] = table[kind] ?? [];
          // without the rule, the lens masks the hit: it is a hit, and the case tests something
          const rawHit = await unruled(dir, fill(args, hit));
          if (masks(rawHit) <= masks(await unruled(dir, fill(args, miss))))
            vacuous.push(`${args} ${kind}`);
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
      expect(vacuous).toEqual([]);
      expect(differ).toEqual([]);
      expect(compared).toBeGreaterThan(500);
    },
    600_000 * SLOW,
  );
});

/** The command a line of arguments runs (`puzzle hint add`), as the CLI's tree names it. */
interface Node {
  readonly name: string;
  readonly subcommands: readonly { readonly commands: readonly Node[] }[];
  buildHelpDoc(path: string[]): { readonly flags: readonly { name: string }[] };
}
const pathOf = (args: readonly string[]) => {
  let node = command as unknown as Node;
  const path: string[] = [];
  for (const a of args) {
    const next = node.subcommands
      .flatMap((g) => g.commands)
      .find((c) => c.name === a);
    if (next === undefined) break;
    node = next;
    path.push(a);
  }
  const flags = node.buildHelpDoc(path).flags.map((f) => f.name);
  return {
    path: path.join(" "),
    gmReply: flags.includes("gm-reply"),
    gm: flags.includes("gm"),
  };
};

/** A hidden thing and a word of the same shape that names nothing, for the property. */
const SWAPS: readonly (readonly [string, string])[] = [
  ["Rook", "Quorble"],
  ["rook", "quorble"],
  ["Sister Ide", "Quorble Vant"],
  ["the cellar key", "the quorble vant"],
  ["forty silver marks", "forty quorble vants"],
  ["nightshade", "hemlockry"],
  ["debt", "quib"],
];
/** The other words a value is built of: hidden things too, and words that name nothing. */
const WORDS = ["Rook", "Sister Ide", "debt", "the cellar key", "zib", "wren"];
const MARKS = [
  ..."+-*/,:=.;|()[]'\"“”_\\@#~",
  ...[" ", "\u00a0", "\t", "\u200b", "\u0301", "\uff21"],
];
const FORMS = [
  (v: string) => v,
  (v: string) => `2d6+${v}`,
  (v: string) => `wren,${v}`,
  (v: string) => `${v}=1`,
  (v: string) => `mood=${v}`,
  (v: string) => `hooded-pilgrim:${v}`,
  (v: string) => `${v}:debt`,
];
const TEMPLATES = CASES.map((line) =>
  (line.split(" | ")[0] ?? "").replace("@pair", "@"),
);

describe("a party refusal is the same whichever hidden thing a value holds (issue #68, item 3)", () => {
  let dir = "";
  let pristine = "";
  beforeAll(async () => {
    dir = await campaign();
    pristine = join(tempDir(), "pristine");
    made.push(join(pristine, ".."));
    cpSync(dir, pristine, { recursive: true });
  }, 60_000 * SLOW);
  /**
   * Whether the command's --gm leaves its refusal the party's (--gm as "nobody sees the change"),
   * not the GM's view, which may repeat anything: Rook, typed with --gm, comes back unmasked.
   */
  const party = new Map<string, boolean>();
  const gmIsTheParty = async (template: string) => {
    const known = party.get(template);
    if (known !== undefined) return known;
    const args = fill(template, "Rook");
    const is =
      pathOf(args).gm &&
      !(await unruled(dir, [...args, "--gm"])).includes("Rook");
    party.set(template, is);
    return is;
  };
  /** A command that succeeded changed the campaign: put it back as it was. */
  const restore = () => {
    rmSync(dir, { recursive: true, force: true });
    cpSync(pristine, dir, { recursive: true });
  };

  it(
    "swapping a hidden thing for a word of its shape, in any value of any swept argument, with or without --gm, never changes the reply",
    async () => {
      let refused = 0;
      let landed = 0;
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...TEMPLATES),
          fc.constantFrom(...SWAPS),
          fc.array(
            fc.tuple(fc.constantFrom(...WORDS), fc.constantFrom(...MARKS)),
            {
              maxLength: 2,
            },
          ),
          fc.nat(2),
          fc.constantFrom(...FORMS),
          fc.boolean(),
          async (template, [hit, miss], around, at, form, gm) => {
            const value = (slot: string) => {
              const parts = around.map(([w, m]) => `${w}${m}`);
              parts.splice(Math.min(at, parts.length), 0, slot);
              return form(parts.join(""));
            };
            const flag = gm && (await gmIsTheParty(template)) ? ["--gm"] : [];
            const argv = (slot: string) => [
              ...fill(template, value(slot)),
              ...flag,
            ];
            const m = await reply(dir, argv(miss));
            if (/^0\n/.test(m)) return restore();
            const h = await reply(dir, argv(hit));
            if (/^0\n/.test(h)) restore();
            refused++;
            if (
              masks(await unruled(dir, argv(hit))) >
              masks(await unruled(dir, argv(miss)))
            )
              landed++;
            expect(h, argv(hit).join(" ")).toBe(m);
            expect(
              await reply(dir, [...argv(hit), "--json"]),
              argv(hit).join(" "),
            ).toBe(await reply(dir, [...argv(miss), "--json"]));
          },
        ),
        { numRuns: 1000, seed: 68_003 },
      );
      // most runs compared refusals, and in many the lens alone would have told the hit
      // (with this seed: 998 refused, 594 where the lens alone would have told the hit)
      expect(refused).toBeGreaterThan(900);
      expect(landed).toBeGreaterThan(500);
    },
    900_000 * SLOW,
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
    // learn's --gm-reply is the party's view too, so the hint does not point to it
    expect(hit).toEqual({
      code: 2,
      text: "error UNKNOWN_ENTITY: No character or NPC has the id “…” (<who>).\n",
      error: {
        code: "UNKNOWN_ENTITY",
        message: "No character or NPC has the id “…” (<who>).",
        hint: null,
      },
    });
    expect(party(["learn", "Quorble", "x"])).toEqual(hit);
  });
  it("learn --secret <entity>:<secret value>: [hidden] no longer confirms it", () => {
    const hit = party([
      ...["learn", "wren", "x", "--secret"],
      "hooded-pilgrim:the cellar key",
    ]);
    expect(hit).toEqual({
      code: 2,
      text: "error UNKNOWN_SECRET: “…” (--secret) has no secret “…” (--secret).\n",
      error: {
        code: "UNKNOWN_SECRET",
        message: "“…” (--secret) has no secret “…” (--secret).",
        hint: null,
      },
    });
    expect(
      party([
        ...["learn", "wren", "x", "--secret"],
        "hooded-pilgrim:the quorble vant",
      ]),
    ).toEqual(hit);
  });
  it("set <id> <secret key>=<value>: the refusal names no key, though it still tells the key is secret", () => {
    expect(party(["set", "tall-smith", "debt=1"])).toEqual({
      code: 1,
      text: "error USAGE: “…” (<key=value>) is a secret fact of “…” (<id>): change it with --secret, or open it with --reveal ….\nhint: --gm-reply gives the whole reply.\n",
      error: {
        code: "USAGE",
        message:
          "“…” (<key=value>) is a secret fact of “…” (<id>): change it with --secret, or open it with --reveal ….",
        hint: "--gm-reply gives the whole reply.",
      },
    });
  });
});

describe("the reviewer's cases (issue #68, item 3)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await campaign();
  }, 60_000 * SLOW);
  // [the hit, the miss]: each pair must read the same in the party's reply
  const SAME: readonly (readonly [string[], string[]])[] = [
    [
      ["set", "Rook", "mood=calm", "--gm"],
      ["set", "Quorble", "mood=calm", "--gm"],
    ],
    [
      ["thread", "add", "x", "--about", "Rook", "--gm"],
      ["thread", "add", "x", "--about", "Quorble", "--gm"],
    ],
    [
      ["roll", "2d6+Rook", "--who", "wren"],
      ["roll", "2d6+Quorble", "--who", "wren"],
    ],
    [
      ["roll", "2d6+nightshade", "--who", "wren"],
      ["roll", "2d6+hemlock", "--who", "wren"],
    ],
    [
      ["set", "wren", "languages=lowland Rook"],
      ["set", "wren", "languages=lowland Quorble"],
    ],
    [
      ["setup", "answer", "modules", "economy Rook"],
      ["setup", "answer", "modules", "economy Quorble"],
    ],
    [
      ["learn", "Rook”x", "x"],
      ["learn", "Quorble”x", "x"],
    ],
    [
      ["learn", "wren", "x", "--secret", "Rook,wren:debt"],
      ["learn", "wren", "x", "--secret", "Quorble,wren:debt"],
    ],
    [
      ["set", "hooded-pilgrim", "Rook:x=1"],
      ["set", "hooded-pilgrim", "Quorble:x=1"],
    ],
    [
      ["learn", "wren", "x", "--secret", "hooded-pilgrim:“the cellar key"],
      ["learn", "wren", "x", "--secret", "hooded-pilgrim:“the quorble vant"],
    ],
    [
      ["learn", "Rook", "x", "--gm-reply"],
      ["learn", "Quorble", "x", "--gm-reply"],
    ],
  ];
  it("a value with marks or several words, --gm, and a lensed --gm-reply", async () => {
    for (const [hit, miss] of SAME)
      for (const json of [[], ["--json"]]) {
        const m = await reply(dir, [...miss, ...json]);
        expect(m, miss.join(" ")).toMatch(/^[1-5]\n/);
        expect(await reply(dir, [...hit, ...json]), hit.join(" ")).toBe(m);
      }
  });
  it("a command's name in a hint stays, whatever was typed", async () => {
    const hint = async (...args: string[]) =>
      String(
        (
          (await bardoIn(dir, ...args, "--json")).json?.error as {
            hint?: string;
          }
        )?.hint,
      );
    expect(await hint("quest", "show", "list")).toBe(
      "bardo quest list shows the quests.",
    );
    expect(await hint("module", "on", "module")).toContain(
      "bardo module lists them",
    );
    expect(await hint("rules", "show", "add")).toContain(
      "Draft it with bardo rules add.",
    );
    expect(await hint("table", "roll", "table")).toContain(
      "List the tables with bardo table, write one with bardo table add",
    );
  });
  it("several values for one argument: the reply says which", async () => {
    const message = async (...args: string[]) =>
      String(
        (
          (await bardoIn(dir, ...args, "--json")).json?.error as {
            message?: string;
          }
        )?.message,
      );
    expect(await message("move", "wren", "tamsn", "--to", "square")).toBe(
      "No character or NPC has the id “…” (<ids>, 2nd).",
    );
  });
});

describe("the hint points to --gm-reply only where it gives the GM's whole refusal (issue #68, item 3)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await campaign();
  }, 60_000 * SLOW);
  it(
    "the pointer is given for exactly the invocations whose --gm-reply gives the unlensed refusal (bond and profile: a change, not a read)",
    async () => {
      const wrong: string[] = [];
      let lensed = 0;
      let whole = 0;
      const lines = [
        ...CASES.map((line) => line.split(" | ")[0] ?? ""),
        // the changing forms of bond and profile
        "bond @ wren friendly",
        "bond wren @ friendly --note x",
        "profile @ --goal x",
        "profile @ --clear goal",
        "bond @ --clear-note",
      ];
      for (const line of lines) {
        const args = fill(line, "Rook:debt").map((a) =>
          a === "Rook:debt" && !line.includes("@pair") ? "Rook" : a,
        );
        const { path, gmReply } = pathOf(args);
        if (!gmReply) continue;
        const out = await unruled(dir, [...args, "--gm-reply"]);
        if (/^0\n/.test(out)) continue;
        const points = invocationOf(command, args).gmReply;
        if (/a tall smith|\[hidden\]/.test(out)) {
          lensed++;
          if (points) wrong.push(`${path}: ${args.join(" ")} is lensed`);
        } else if (out.includes("Rook")) {
          whole++;
          if (!points) wrong.push(`${path}: ${args.join(" ")} is whole`);
        }
      }
      expect(wrong).toEqual([]);
      expect(lensed + whole).toBeGreaterThan(30);
    },
    600_000 * SLOW,
  );
});

describe("what a typed value stands in, and how a refusal reads (issue #68, item 3)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await campaign();
  }, 60_000 * SLOW);
  const error = async (...args: string[]) =>
    (await bardoIn(dir, ...args, "--json")).json?.error as {
      message: string;
      hint: string | null;
    };
  it("map --svg quotes the path, so a hidden name, a guess and any word read alike", async () => {
    for (const path of ["Rook", "rook", "Zorq", "brannoc-x"])
      expect(await error("map", "--svg", path), path).toEqual({
        code: "NOT_SVG",
        message: "“…” (--svg) is not a .svg file inside the campaign folder.",
        hint: null,
      });
  });
  it("a file an entity's id names is shown: only a table's or a rule's, which may be missing, is not", async () => {
    // an existing file of an entity the GM typed by its id: a miss is refused as an unknown id
    const dir = await campaign();
    renameSync(join(dir, "npcs/hollis.md"), join(dir, "npcs/Hollis.md"));
    expect(
      (await bardoIn(dir, "--json", "counter", "hollis", "hp", "-1")).json
        ?.error,
    ).toMatchObject({
      message:
        "npcs/Hollis.md would not read back: its id does not match its name.",
    });
    expect((await error("table", "show", "raids")).message).toBe(
      "No table has the id “…” (<id>) (no file tables/….md).",
    );
  });
  it("a word of one letter makes no quote share it: a place id is not blanked for an A", async () => {
    // the lens never hides one letter, so it is no word a quote can share with a typed value
    expect((await error("move", "wren", "--to", "A")).message).toBe(
      "No place has the id “A”.",
    );
    expect((await error("move", "wren", "--to", "a-o x")).message).toBe(
      "No place has the id “…” (--to).",
    );
  });
  it("a hint that ends with a command takes a full stop before the pointer; a flag's own value drops its label", async () => {
    await bardoIn(
      dir,
      "add",
      "thing",
      "Lamp",
      "--id",
      "lamp",
      "--at",
      "lantern-inn",
    );
    const hint = (await error("equip", "tamsin", "lamp")).hint;
    expect(hint).toBe(
      "Give it to them first: bardo give … --to …. --gm-reply gives the whole reply.",
    );
    expect((await error("time", "advance", "--until", "Rook")).message).toBe(
      "--until “…” names no date or pending consequence.",
    );
  });
  it("a change by bond or profile replies with what was typed under --gm-reply, a read does not", async () => {
    expect((await error("bond", "Rook", "wren", "friendly")).hint).toBe(
      "--gm-reply gives the whole reply.",
    );
    // a read of an NPC the party has not met points to --gm, as a read of a miss does
    expect((await error("bond", "Rook")).hint).toBe(
      (await error("bond", "Quorble")).hint,
    );
    expect((await error("profile", "Rook", "--goal", "x")).hint).toBe(
      "--gm-reply gives the whole reply.",
    );
    expect((await error("profile", "Rook")).hint).toBe(
      (await error("profile", "Quorble")).hint,
    );
  });
  it("create's stat typed twice is quoted", async () => {
    const rule = `---
bardo: creation
id: making
stats:
  - luck: 0..3
points: 4
costs: 0=0, 1=1, 2=2, 3=4
---

Buy luck.
`;
    const camp = await campaign();
    writeFileSync(join(camp, "rules/making.md"), rule);
    expect(
      (await bardoIn(camp, "add", "npc", "Luck", "--shown-as", "a sly gambler"))
        .code,
    ).toBe(0);
    const twice = async (stat: string) =>
      (
        await bardoIn(
          camp,
          ...["create", "x", "X", "--assign", `${stat}=1`],
          ...["--assign", `${stat}=2`, "--json"],
        )
      ).json?.error;
    expect(await twice("luck")).toEqual(await twice("quorb"));
    expect(((await twice("luck")) as { message: string }).message).toBe(
      "“…” (--assign, 1st) is assigned twice.",
    );
  });
});

describe("a good the market does not sell is quoted (issue #68, item 3)", () => {
  it("a hidden name that is a good reads as a good that is not", async () => {
    const dir = copyExample();
    made.push(join(dir, ".."));
    const file = join(dir, "bardo.json");
    const cfg = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(
      file,
      `${JSON.stringify({ ...cfg, modules: [...cfg.modules, "economy"], world: { seed: "abcdef12" } }, null, 2)}\n`,
    );
    const steps = [
      ...["world", "seed", "--regions", "1", "--join", "square"],
      ...["--seed", "abcdef12"],
    ];
    for (const args of [
      steps,
      ["counter", "wren", "purse.mark", "=500"],
      ["travel", "wren", "--to", "drudraernlaest-db987b"],
      ["add", "npc", "Cloth", "--shown-as", "a bolt seller"],
    ])
      expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);
    const buy = async (good: string) =>
      reply(dir, ["buy", "wren", good, "--json"]);
    const hit = await buy("cloth");
    expect(hit).toContain("has no “…” (<good>)");
    expect(await buy("tools")).toBe(hit);
  });
});

describe("the GM's replies are as before (issue #68, item 3)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await campaign();
  }, 60_000 * SLOW);
  // [the command, the flag that makes its reply the GM's, the GM's error as main gave it]
  const GM: readonly (readonly [string[], string, Record<string, unknown>])[] =
    [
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
        ["roll", "2d6+Rook", "--who", "wren"],
        "--gm-reply",
        {
          code: "UNKNOWN_STAT",
          message: "wren has no fact or counter “rook”.",
          hint: null,
        },
      ],
      [
        ["set", "tall-smith", "debt=1"],
        "--gm-reply",
        {
          code: "USAGE",
          // the entity is quoted now, as every value typed is
          message:
            "“debt” is a secret fact of “tall-smith”: change it with --secret, or open it with --reveal debt.",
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
        ["quest", "show", "Rook"],
        "--gm",
        {
          code: "UNKNOWN_QUEST",
          message: "No quest has the id “Rook”.",
          hint: "bardo quest list shows the quests.",
        },
      ],
    ];
  it("--gm-reply and a --gm view give the whole refusal, word for word as before; the party's leaves the value out", () => {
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
        hint: string;
      };
      expect(party.message, args.join(" ")).toContain("“…” (");
      expect(party.message, args.join(" ")).not.toMatch(
        /rook|tall smith|quorble/i,
      );
      if (flag === "--gm-reply")
        expect(party.hint, args.join(" ")).toContain(
          "--gm-reply gives the whole reply.",
        );
    }
  });
  it("a command typed with --gm whose reply is still the party's follows the rule", () => {
    const party = bardoBin(dir, [
      ...["thread", "add", "x", "--about", "Rook", "--gm", "--json"],
    ]).json?.error;
    expect(party).toEqual({
      code: "UNKNOWN_ENTITY",
      message: "Nothing has the id “…” (--about).",
      hint: null,
    });
  });
});
