// The party's reply, and every party view, hold nothing that tells what is hidden from them: a
// GM-only clock's refusals, a secret place's name and an unmet NPC's refusals are those of an id
// nothing has. Each case runs on twin campaigns that differ only in what is hidden and compares
// the whole output: exit code, text, stderr and the --json line.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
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

const twin = async (setup: readonly (readonly string[])[]) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  const config = JSON.parse(readFileSync(join(dir, "bardo.json"), "utf8"));
  writeFileSync(
    join(dir, "bardo.json"),
    `${JSON.stringify({ ...config, modules: MODULES }, null, 2)}\n`,
  );
  const first = await bardoIn(dir, "check", "--accept");
  expect(first.code, first.stdout + first.stderr).toBe(0);
  const replies: string[] = [];
  for (const args of setup) replies.push(await reply(dir, args));
  return { dir, replies };
};

const reply = async (dir: string, args: readonly string[]) => {
  const out: string[] = [];
  for (const json of [[], ["--json"]]) {
    const r = await bardoIn(dir, ...args, ...json);
    // the time a command ran at is its own, whatever the campaign
    out.push(
      `${r.code}\n${r.stdout}\n${r.stderr}`.replace(/"ts":"[^"]*"/g, '"ts":""'),
    );
  }
  return out.join("\n--json--\n");
};

describe("a party clock command on a GM-only clock", () => {
  const TICKS = ["", "1", "-1", "x", "0", "99", "1 --reason <!--x"];
  it(
    "is refused as an id nothing has, and changes nothing",
    async () => {
      const gm = await twin([
        ["clock", "add", "Doom", "2", "--id", "doom", "--gm"],
        ["clock", "tick", "doom", "2", "--gm"],
      ]);
      const none = await twin([]);
      const lines = [
        ...TICKS.map((t) =>
          ["clock", "tick", "doom", ...t.split(" ")].filter(Boolean),
        ),
        ["clock", "remove", "doom"],
      ];
      for (const args of lines) {
        const miss = await reply(none.dir, args);
        expect(miss, args.join(" ")).toContain("UNKNOWN_CLOCK");
        expect(await reply(gm.dir, args), args.join(" ")).toBe(miss);
      }
      const list = await bardoIn(gm.dir, "clock", "--gm");
      expect(list.stdout).toContain("Doom 2/2");
      const asGm = await bardoIn(gm.dir, "clock", "tick", "doom", "--gm-reply");
      expect(asGm.stderr).toContain("CLOCK_FULL");
      const back = await bardoIn(gm.dir, "clock", "tick", "doom", "-1", "--gm");
      expect(back.code, back.stderr).toBe(0);
      const gone = await bardoIn(gm.dir, "clock", "remove", "doom", "--gm");
      expect(gone.code, gone.stderr).toBe(0);
      expect(gone.stdout).toContain("Removed clock doom.");
    },
    120_000 * SLOW,
  );
});

describe("a hidden name's plain ASCII spelling in text the GM wrote", () => {
  const setup = (name: string, said: string, before = false) => {
    const npc = [
      ["add", "npc", name, "--shown-as", "a stranger", "--at", "lantern-inn"],
    ];
    const text = [
      ["thread", "add", `${said} is late`],
      ["record", `${said} came in`],
    ];
    return before ? [...text, ...npc] : [...npc, ...text];
  };
  it(
    "reads as the hidden name in every party view",
    async () => {
      for (const before of [false, true]) {
        const a = await twin(setup("Bjørn", "Bjorn", before));
        const b = await twin(setup("Quuxal", "Quuxal", before));
        for (const view of [
          ["thread"],
          ["thread", "--all"],
          ["history"],
          ["brief"],
          ["search", "late"],
          ["search", "came"],
          ["scene"],
        ]) {
          const shown = await reply(a.dir, view);
          expect(shown, view.join(" ")).toBe(await reply(b.dir, view));
          expect(shown, view.join(" ")).not.toMatch(/Bjorn|Bjørn/);
        }
      }
    },
    120_000 * SLOW,
  );
});

describe("a secret place's name", () => {
  const setup = (name: string) =>
    [
      ["add", "place", name, "--id", "vault", "--gm"],
      ["add", "npc", "Mel", "--id", "mel", "--at", "square"],
      ["thread", "add", "Who rings the bell", "--about", "vault"],
      ["world", "routine", "mel", "--home", "vault"],
      ["add", "thing", "Idol", "--id", "idol", "--at", "vault"],
      ["add", "npc", "Brin", "--id", "brin", "--at", "vault"],
    ] as const;
  const VIEWS = [
    ["scene"],
    ["history"],
    ["brief"],
    ["thread"],
    ["thread", "--all"],
    ["search", "bell"],
    ["search", "idol"],
    ["map"],
    ["profile", "mel"],
    ["quest"],
    ["scene", "--as", "wren"],
  ];

  it(
    "is in no party reply or view while the party has not found the place",
    async () => {
      const real = "Zorgrot";
      const other = "Quuxville";
      const a = await twin(setup(real).map((s) => [...s]));
      const b = await twin(setup(other).map((s) => [...s]));
      expect(a.replies).toEqual(b.replies);
      for (const r of a.replies) expect(r).not.toContain(real);
      for (const view of VIEWS) {
        const shownA = await reply(a.dir, view);
        expect(shownA, view.join(" ")).toBe(await reply(b.dir, view));
        expect(shownA, view.join(" ")).not.toContain(real);
      }
      const threads = await reply(a.dir, ["thread"]);
      expect(threads).toContain("[hidden]");
      const gm = await bardoIn(a.dir, "thread", "--gm");
      expect(gm.stdout).toContain(real);
    },
    240_000 * SLOW,
  );

  it(
    "shows once a party character has discovered the place",
    async () => {
      const a = await twin(setup("Zorgrot").map((s) => [...s]));
      const found = await bardoIn(a.dir, "discover", "vault");
      expect(found.code, found.stdout + found.stderr).toBe(0);
      const threads = await bardoIn(a.dir, "thread");
      expect(threads.stdout).toContain("About: Zorgrot");
    },
    120_000 * SLOW,
  );
});
