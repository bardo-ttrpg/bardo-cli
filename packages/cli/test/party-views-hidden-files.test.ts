import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoBin, bardoIn, cleanup, copyExample, tempDir } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

const put = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const entity = (kind: string, id: string, name: string, extra = "") =>
  `---\nbardo: ${kind}\nid: ${id}\nname: "${name}"\n${kind === "place" ? "" : "at: old-mill\n"}${extra}---\n\nText.\n`;

interface Broken {
  readonly path: string;
  readonly text: string;
}
const NPC = "npcs/stranger.md";
const BROKEN: Record<string, Broken> = {
  badYaml: {
    path: NPC,
    text: entity("npc", "stranger", "Stranger Mara").replace(
      "at: old-mill",
      "at: [old-mill",
    ),
  },
  badKind: { path: NPC, text: "---\nbardo: nonsense\nid: stranger\n---\n" },
  badPlace: {
    path: "places/ghost-mill.md",
    text: "---\nbardo: place\nid: ghost-mill\nname: [Ghost\n---\n",
  },
  badThing: {
    path: "things/odd-coin.md",
    text: "---\nbardo: thing\nid: odd-coin\nname: Odd Coin\nat: [x\n---\n",
  },
};

const campaign = (variant: Broken | null) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  for (const args of [
    ["module", "on", "exploration"],
    ["time", "advance", "2h"],
    ["add", "npc", "Bob"],
  ])
    expect(bardoBin(dir, args).code).toBe(0);
  if (variant !== null) put(dir, variant.path, variant.text);
  return dir;
};
const twin = () => campaign(null);

const whole = async (dir: string, ...args: string[]) => {
  const plain = await bardoIn(dir, ...args);
  const json = await bardoIn(dir, "--json", ...args);
  return {
    code: [plain.code, json.code],
    text: plain.stdout + plain.stderr,
    json: (json.stdout + json.stderr).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "T"),
  };
};

const VIEWS: readonly string[][] = [
  ["history"],
  ["history", "--rolls"],
  ["history", "--as", "wren"],
  ["brief"],
  ["brief", "--for", "tamsin"],
  ["time"],
  ["map"],
];

describe("party views read past a GM-only file that cannot be read", () => {
  for (const [name, v] of Object.entries(BROKEN))
    describe(name, () => {
      it("gives the party the output of the campaign without that file", async () => {
        const broken = campaign(v);
        const absent = twin();
        for (const args of VIEWS) {
          const a = await whole(absent, ...args);
          expect(a.code[0], args.join(" ")).toBe(0);
          expect(await whole(broken, ...args), args.join(" ")).toEqual(a);
        }
      });

      it("lets a roll that does not use the file go ahead", async () => {
        const broken = campaign(v);
        const r = await bardoIn(broken, "roll", "1d6", "--reason", "x");
        expect(r.stdout + r.stderr).not.toMatch(/BAD_FILE/);
        expect(r.code).toBe(0);
      });

      it("refuses a roll that names the file as it refuses an id that names nothing", async () => {
        const id = (v.path.split("/").pop() ?? "").replace(".md", "");
        for (const flag of ["--target", "--who", "--vs"]) {
          const run = (dir: string) =>
            bardoIn(dir, "roll", "1d6", "--reason", "x", flag, id);
          const absent = await run(twin());
          expect(absent.code, flag).not.toBe(0);
          const got = await run(campaign(v));
          expect({ ...got, json: null }, flag).toEqual({
            ...absent,
            json: null,
          });
        }
      });
    });

  describe("a broken file whose secret appears in visible text", () => {
    const BELL = (at: string) =>
      `---\nbardo: npc\nid: bell\nname: "Bell Ringer"\nat: ${at}\nsecret:\n  plot: "chapel bell"\n---\n\nText.\n`;
    const VIEWS_SECRET: readonly string[][] = [
      ["quest"],
      ["scene"],
      ["scene", "--as", "wren"],
      ["search", "chapel"],
      ["brief"],
      ["history"],
    ];
    it("gives the party what it gets when that file reads", async () => {
      const broken = campaign(null);
      put(broken, "npcs/bell.md", BELL("[square"));
      const readable = campaign(null);
      put(readable, "npcs/bell.md", BELL("square"));
      for (const args of VIEWS_SECRET) {
        const a = await whole(readable, ...args);
        expect(a.code[0], args.join(" ")).toBe(0);
        expect(await whole(broken, ...args), args.join(" ")).toEqual(a);
      }
    });
    it("never prints the secret's words", async () => {
      const broken = campaign(null);
      put(broken, "npcs/bell.md", BELL("[square"));
      for (const args of VIEWS_SECRET) {
        const w = await whole(broken, ...args);
        expect(w.text + w.json, args.join(" ")).not.toMatch(/chapel bell/i);
      }
      const q = await bardoIn(broken, "quest");
      expect(q.stdout).toContain("[hidden] of Millbrook");
    });
  });

  describe("a GM-only file is read past only when everything it hides is known", () => {
    const WORD = "silver-ghost";
    const GHOST = (edit: (s: string) => string = (s) => s) =>
      edit(
        `---\nbardo: npc\nid: ghost\nname: "Sister Ide"\nshown_as: "a hooded pilgrim"\nat: old-mill\nsecret:\n  token: "${WORD}"\n---\n\nText.\n`,
      );
    const PARTY_VIEWS: readonly string[][] = [
      ["history"],
      ["brief"],
      ["scene"],
      ["search", "silver"],
      ["search", "Sister"],
      ["quest"],
    ];
    // the campaign is made once (its commands spawn the built bin) and copied for each file
    let recorded: string | null = null;
    const named = (text: string | null) => {
      if (recorded === null) {
        recorded = campaign(null);
        expect(
          bardoBin(recorded, [
            "record",
            `Sister Ide keeps the ${WORD} in her coat.`,
            "--who",
            "wren",
          ]).code,
        ).toBe(0);
      }
      const parent = tempDir();
      made.push(parent);
      const dir = join(parent, "campaign");
      cpSync(recorded, dir, { recursive: true });
      if (text !== null) put(dir, "npcs/ghost.md", text);
      return dir;
    };
    const everything = async (dir: string, args: readonly string[]) => {
      const plain = await bardoIn(dir, ...args);
      const json = await bardoIn(dir, "--json", ...args);
      return {
        code: [plain.code, json.code],
        text: plain.stdout + plain.stderr,
        json: (json.stdout + json.stderr).replace(
          /\d{4}-\d\d-\d\dT[\d:.]+Z/g,
          "T",
        ),
      };
    };
    const noWords = (w: { text: string; json: string }, label: string) =>
      expect(w.text + w.json, label).not.toMatch(
        /silver|Sister|Ide\b|ghost\.md|npcs\//i,
      );

    it("never prints the secret or the name when one line of secret: does not read, and refuses with a reply that names no file", async () => {
      const readable = named(GHOST());
      const twins = new Map<string, Awaited<ReturnType<typeof everything>>>();
      for (const args of PARTY_VIEWS)
        twins.set(args.join(" "), await everything(readable, args));
      for (const broken of [
        GHOST((s) => s.replace(`"${WORD}"`, `[${WORD}`)),
        GHOST((s) => s.replace(`"${WORD}"`, `"${WORD}`)),
        GHOST((s) =>
          s.replace(`  token: "${WORD}"`, `  token: "${WORD}"\n bad`),
        ),
        GHOST((s) => s.replace(`  token: "${WORD}"`, `\ttoken: "${WORD}"`)),
        GHOST((s) =>
          s.replace('shown_as: "a hooded pilgrim"', "shown_as: [a hooded"),
        ),
        GHOST((s) => s.replace('name: "Sister Ide"', "name: [Sister Ide")),
        GHOST((s) => s.replace("\n---\n", "\n")),
      ]) {
        const dir = named(broken);
        for (const args of PARTY_VIEWS) {
          const label = `${args.join(" ")} ${broken}`;
          const got = await everything(dir, args);
          const twin = twins.get(args.join(" "));
          noWords(got, label);
          if (got.code[0] === 0) expect(got, label).toEqual(twin);
          else {
            expect(got.code, label).toEqual([4, 4]);
            expect(got.text, label).toContain(
              "A campaign file cannot be read.",
            );
          }
          // the party's commands refuse, they are not answered without the file
          expect((await bardoIn(dir, "history")).code).toBe(4);
          expect((await bardoIn(dir, "scene")).code).toBe(4);
          // the GM's commands name it
          expect((await bardoIn(dir, "quest", "--gm")).code).toBe(4);
        }
        // about 40 commands: it ran past the 15 s default on Ubuntu in CI runs 49182473244 and
        // 49190111856
      },
      60_000 * SLOW,
    );

    it("reads past a file with a broken line elsewhere in its header, with the output of the same file readable", async () => {
      const readable = named(GHOST());
      for (const broken of [
        GHOST((s) => s.replace("at: old-mill", "at: [old-mill")),
        GHOST((s) => s.replace("bardo: npc", "bardo: nonsense")),
        GHOST((s) => s.replace("at: old-mill", "at: old-mill\n  bad: : :")),
      ]) {
        const dir = named(broken);
        for (const args of PARTY_VIEWS) {
          const label = `${args.join(" ")} ${broken}`;
          const got = await everything(dir, args);
          noWords(got, label);
          expect(got.code[0], label).toBe(0);
          expect(got, label).toEqual(await everything(readable, args));
        }
      }
    });

    it("treats a file with no entity header as no entity, as the unchanged build does", async () => {
      const absent = named(null);
      for (const text of [
        `---\nname: "Sister Ide"\nsecret:\n  token: "${WORD}"\n---\n`,
        `---\n: : :\nname: "Sister Ide"\n---\n`,
        `No header here.\n`,
      ]) {
        const dir = named(text);
        for (const args of PARTY_VIEWS)
          expect(
            await everything(dir, args),
            `${args.join(" ")} ${text}`,
          ).toEqual(await everything(absent, args));
      }
    });
  });

  describe("a duplicate id", () => {
    const KINDS = {
      characters: "character",
      npcs: "npc",
      places: "place",
      things: "thing",
    } as const;
    type Folder = keyof typeof KINDS;
    const FOLDERS = Object.keys(KINDS) as Folder[];
    const UNREADABLE =
      "A campaign file cannot be read. Fix it by hand, then run bardo check.";
    const files = (dir: string) =>
      new Map(
        (readdirSync(dir, { recursive: true }) as string[])
          .filter((f) => /\.(md|json|jsonl)$/.test(f))
          .map((f) => [f, readFileSync(join(dir, f), "utf8")] as const),
      );
    const stamp = (s: string) => s.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "T");
    const once = async (dir: string, ...args: string[]) => {
      const r = await bardoIn(dir, ...args);
      return { code: r.code, stdout: stamp(r.stdout), stderr: stamp(r.stderr) };
    };

    /** Two files of one id in two folders: GM-only (a new id) or ones the party may see (lantern-inn, wren). */
    const pairOf = (a: Folder, b: Folder, visible: boolean) => {
      const dir = campaign(null);
      const id = visible ? "lantern-inn" : "ghost-mill";
      const at = (f: Folder) => `${f}/${id}.md`;
      for (const f of [a, b])
        if (!(visible && f === "places"))
          put(dir, at(f), entity(KINDS[f], id, "Dup Name"));
      return { dir, paths: [a, b].map(at), id };
    };
    const PAIRS = FOLDERS.flatMap((a, i) =>
      FOLDERS.slice(i + 1).map((b) => [a, b] as const),
    );
    const PARTY_COMMANDS: readonly string[][] = [
      ["history"],
      ["brief"],
      ["time"],
      ["map"],
      ["scene"],
      ["set", "wren", "grit=3"],
      ["roll", "1d6", "--reason", "x"],
      ["record", "Smoke rises."],
    ];

    it(
      "gives the party the output of the campaign without the copies, and refuses a write with one message that names no file, whichever folders and whoever may see the copies",
      async () => {
        const seen = new Map<string, string>();
        const absent = campaign(null);
        for (const [a, b] of PAIRS)
          for (const visible of [false, true]) {
            const { dir } = pairOf(a, b, visible);
            for (const [n, args] of PARTY_COMMANDS.entries()) {
              const label = `${a}+${b} ${visible ? "visible" : "hidden"} ${args.join(" ")}`;
              const plain = await once(dir, ...args);
              const json = await once(dir, "--json", ...args);
              if (n < 5) {
                expect(plain, label).toEqual(await once(absent, ...args));
                expect(json, label).toEqual(
                  await once(absent, "--json", ...args),
                );
                continue;
              }
              expect(plain.code, label).not.toBe(0);
              expect(plain.stdout + plain.stderr, label).toContain(UNREADABLE);
              expect(plain.stdout + plain.stderr, label).not.toMatch(
                /ghost-mill|lantern-inn\.md|\.md/,
              );
              for (const [k, v] of [
                ["plain", plain],
                ["json", json],
              ] as const) {
                const key = `${args.join(" ")} ${k}`;
                const text = JSON.stringify(v);
                seen.set(key, seen.get(key) ?? text);
                expect(text, label).toBe(seen.get(key));
              }
            }
          }
      },
      600_000 * SLOW,
    );

    describe("party check on duplicate ids is as it was before this change", () => {
      const BROKEN = (kind: string, id: string) =>
        `---\nbardo: ${kind}\nid: ${id}\nname: [x\n---\n`;
      const CASES: Record<string, readonly (readonly [string, string])[]> = {
        "npcs/zed.md and places/zed.md": [
          ["npcs/zed.md", entity("npc", "zed", "Zed")],
          ["places/zed.md", entity("place", "zed", "Zed")],
        ],
        "npcs/hollis2.md with id hollis": [
          ["npcs/hollis2.md", entity("npc", "hollis", "Hollis")],
        ],
        "npcs/hollis-copy.md with id hollis": [
          ["npcs/hollis-copy.md", entity("npc", "hollis", "Hollis")],
        ],
        "characters/lantern-inn.md as a place": [
          ["characters/lantern-inn.md", entity("place", "lantern-inn", "Inn")],
        ],
        "a readable npcs/wren.md": [
          ["npcs/wren.md", entity("npc", "wren", "Wren")],
        ],
        "a broken npcs/wren.md": [["npcs/wren.md", BROKEN("npc", "wren")]],
        "two broken copies of zed": [
          ["npcs/zed.md", BROKEN("npc", "zed")],
          ["places/zed.md", BROKEN("place", "zed")],
        ],
      };
      const NO_TRACE: ReadonlySet<string> = new Set([
        "npcs/hollis-copy.md with id hollis",
        "characters/lantern-inn.md as a place",
        "a broken npcs/wren.md",
      ]);
      // what the build before this change gives for each campaign (party check, then --gm, text then --json)
      const PINS: Record<string, unknown> = JSON.parse(
        readFileSync(
          new URL(
            "./fixtures/party-check-duplicates-main.json",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      for (const [name, list] of Object.entries(CASES))
        it(name, async () => {
          const dir = campaign(null);
          for (const [path, text] of list) put(dir, path, text);
          const got = [];
          for (const args of [["check"], ["check", "--gm"]])
            got.push(
              await once(dir, ...args),
              await once(dir, "--json", ...args),
            );
          const pinned = PINS[name] as unknown[];
          if (!NO_TRACE.has(name)) return expect(got).toEqual(pinned);
          // the party's check leaves no trace of a GM-only file that shares an id with another
          // (entity-copies-twin.test.ts): it is the check of the campaign without the file
          const absent = campaign(null);
          const party = [];
          for (const args of [["check"]])
            party.push(
              await once(absent, ...args),
              await once(absent, "--json", ...args),
            );
          expect(got.slice(0, 2)).toEqual(party);
          expect(got.slice(2)).toEqual(pinned.slice(2));
        });
    });

    it("leaves every file as it was when a party write is refused", async () => {
      for (const [a, b] of [
        ["characters", "npcs"],
        ["npcs", "things"],
        ["places", "things"],
      ] as const)
        for (const visible of [false, true]) {
          const { dir } = pairOf(a, b, visible);
          const before = files(dir);
          for (const args of PARTY_COMMANDS.slice(5)) {
            expect((await bardoIn(dir, ...args)).code).not.toBe(0);
            expect(files(dir), args.join(" ")).toEqual(before);
          }
          expect(
            (await bardoIn(dir, "condition", "wren", "add", "prone")).code,
          ).not.toBe(0);
          expect(files(dir)).toEqual(before);
        }
    });

    describe("a command run with --gm refuses as it does on main", () => {
      // the replies the unchanged build gives for the same campaign (checked by running its build)
      const MAIN_GM = {
        code: 4,
        stdout: "",
        stderr:
          "error BAD_FILE: A campaign file cannot be read. Fix it by hand, then run bardo check.\nhint: The party view could not be built, so Bardo shows no details. Run bardo check, fix what it reports, then run the command again.\n",
      };
      for (const args of [
        ["set", "ghost-mill", "grit=3", "--gm"],
        ["record", "Smoke rises.", "--who", "ghost-mill", "--gm"],
        ["thread", "add", "Knot", "--about", "ghost-mill", "--gm"],
        ["clue", "add", "A sign", "--points-to", "ghost-mill", "--gm"],
      ])
        it(args.join(" "), async () => {
          const { dir } = pairOf("npcs", "things", false);
          const before = files(dir);
          expect(await once(dir, ...args)).toEqual(MAIN_GM);
          expect(files(dir)).toEqual(before);
        });
      it("hide, which only the GM runs, names both files", async () => {
        const { dir } = pairOf("npcs", "things", false);
        const before = files(dir);
        const r = await once(dir, "hide", "ghost-mill");
        expect(r.code).toBe(4);
        expect(r.stderr).toMatch(
          /^error BAD_FILE: (npcs|things)\/ghost-mill\.md and (npcs|things)\/ghost-mill\.md both use the id ghost-mill\.\n$/,
        );
        expect(files(dir)).toEqual(before);
      });
    });

    it("still reads past the file the party may not see when it cannot be read and the other copy is not there", async () => {
      const dir = campaign(null);
      put(
        dir,
        "npcs/ghost-mill.md",
        "---\nbardo: npc\nid: ghost-mill\nname: [x\n---\n",
      );
      expect((await bardoIn(dir, "history")).code).toBe(0);
    });

    describe("a broken file is judged by the id in its header as well as its name", () => {
      const BROKEN_FACTS = (id: string) =>
        `---\nbardo: npc\nid: ${id}\nname: "Hollis"\nat: old-mill\nfacts:\n  mood: unquoted\n---\n`;
      const hollis = () => {
        const dir = campaign(null);
        put(dir, "npcs/hollis.md", entity("npc", "hollis", "Hollis"));
        put(dir, "npcs/hollis2.md", BROKEN_FACTS("hollis"));
        return dir;
      };

      for (const args of [["scene"], ["history"], ["brief"]])
        it(`party ${args.join(" ")} reads past a broken copy of a readable id, as without it`, async () => {
          const absent = campaign(null);
          put(absent, "npcs/hollis.md", entity("npc", "hollis", "Hollis"));
          expect(await once(hollis(), ...args)).toEqual(
            await once(absent, ...args),
          );
        });

      it("refuses a party-known entity whose file name differs from its id as it does with the file named for it", async () => {
        const text = "---\nbardo: place\nid: lantern-inn\nname: [Inn\n---\n";
        const same = campaign(null);
        rmSync(join(same, "places/lantern-inn.md"));
        put(same, "places/lantern-inn.md", text);
        const renamed = campaign(null);
        rmSync(join(renamed, "places/lantern-inn.md"));
        put(renamed, "places/lantern-copy.md", text);
        for (const args of [["scene"], ["history"], ["brief"]]) {
          const a = await once(same, ...args);
          expect(a.code, args.join(" ")).not.toBe(0);
          expect(await once(renamed, ...args), args.join(" ")).toEqual(a);
        }
      });

      it("still reads past a GM-only file whose id line reads cleanly and matches its name, with nothing else using the id", async () => {
        const dir = campaign(null);
        put(dir, "npcs/ghost-copy.md", BROKEN_FACTS("ghost-copy"));
        const absent = campaign(null);
        for (const args of [["history"], ["brief"]]) {
          const r = await once(dir, ...args);
          expect(r.code, args.join(" ")).toBe(0);
          expect(r, args.join(" ")).toEqual(await once(absent, ...args));
        }
      });

      describe("any other broken file refuses, as on main, with a reply that names no file", () => {
        const BROKEN_BODY = "facts:\n  mood: [unclosed\n";
        const file = (idLines: string, extra = "") =>
          `---\nbardo: npc\n${idLines}name: "Gossip"\nat: lantern-inn\n${BROKEN_BODY}${extra}---\n`;
        const SECRET = 'secret:\n  rumour: "the cellar is flooded"\n';
        const RENAMED: readonly [string, string][] = [
          ["a comment after the id", "id: hollis  # the innkeeper\n"],
          ["an indented id line", "  id: hollis\n"],
          ["two id lines", "id: hollis\nid: hollis\n"],
          ["another case", "id: Hollis\n"],
          ["an escape", 'id: "h\\x6fllis"\n'],
          ["a comment after quotes", "id: 'hollis' # x\n"],
          ["a trailing dot", "id: hollis.\n"],
          ["no id line", ""],
          ["an id other than the name", "id: hollis\n"],
        ];
        for (const [label, idLines] of RENAMED)
          it(`a party-known NPC whose file is replaced by one with ${label}`, async () => {
            const make = (path: string, text: string | null) => {
              const dir = campaign(null);
              rmSync(join(dir, "npcs/hollis.md"));
              if (text !== null) put(dir, path, text);
              return dir;
            };
            const dir = make("npcs/gossip.md", file(idLines, SECRET));
            const nameless = make("npcs/hollis.md", file("id: [x\n", SECRET));
            for (const args of [
              ["scene"],
              ["search", "hollis"],
              ["history"],
              ["brief"],
            ]) {
              const r = await once(dir, ...args);
              expect(r.code, args.join(" ")).not.toBe(0);
              expect(r.stdout + r.stderr, args.join(" ")).toContain(UNREADABLE);
              expect(r.stdout + r.stderr, args.join(" ")).not.toMatch(
                /gossip|\.md/i,
              );
              expect(r, args.join(" ")).toEqual(await once(nameless, ...args));
            }
          });

        const NBSP = "\u00a0";
        for (const [label, idLines] of [
          ["two identical id lines", "id: zed\nid: zed\n"],
          ["a trailing no-break space", `id: zed${NBSP}\n`],
          ["a tab after the colon", "id:\tzed\n"],
        ] as const)
          it(`a hidden file named for its id is refused, not read past, with ${label}`, async () => {
            const dir = campaign(null);
            put(dir, "npcs/zed.md", file(idLines, SECRET));
            for (const args of [["history"], ["brief"]]) {
              const r = await once(dir, ...args);
              expect(r.code, args.join(" ")).not.toBe(0);
              expect(r.stdout + r.stderr, args.join(" ")).toContain(UNREADABLE);
            }
          });

        it("a hidden file named for its id with one id line, spaces around it, is read past", async () => {
          const dir = campaign(null);
          put(dir, "npcs/zed.md", file("id:  zed \n", SECRET));
          expect((await once(dir, "history")).code).toBe(0);
        });

        it("a party character's file replaced by one with a comment after a quoted id", async () => {
          const dir = campaign(null);
          rmSync(join(dir, "characters/tamsin.md"));
          put(
            dir,
            "characters/sage.md",
            `---\nbardo: character\nid: "tamsin" # c\nname: "Tamsin"\nat: lantern-inn\n${BROKEN_BODY}---\n`,
          );
          const r = await once(dir, "scene");
          expect(r.code).not.toBe(0);
          expect(r.stdout + r.stderr).toContain(UNREADABLE);
          expect(r.stdout + r.stderr).not.toMatch(/tamsin|nowhere/i);
        });

        it("two broken copies of one id, each with a comment after the id", async () => {
          const dir = campaign(null);
          const text = `---\nbardo: npc\nid: "zed" # c\nname: "Z"\nat: lantern-inn\n${BROKEN_BODY}---\n`;
          put(dir, "npcs/zed.md", text);
          put(dir, "places/zed.md", text);
          for (const args of [["scene"], ["history"], ["brief"]]) {
            const r = await once(dir, ...args);
            expect(r.code, args.join(" ")).not.toBe(0);
            expect(r.stdout + r.stderr).toContain(UNREADABLE);
          }
        });

        it("a broken copy of a readable file, with a comment after its id", async () => {
          const dir = campaign(null);
          put(dir, "npcs/hollis.md", entity("npc", "hollis", "Hollis"));
          put(dir, "npcs/gossip.md", file("id: hollis  # c\n"));
          for (const args of [["scene"], ["history"], ["brief"]]) {
            const r = await once(dir, ...args);
            expect(r.code, args.join(" ")).not.toBe(0);
            expect(r.stdout + r.stderr).toContain(UNREADABLE);
          }
        });

        it("a file whose id line is clean and matches its name, but another file uses it as its name, is a GM-only copy", async () => {
          const dir = campaign(null);
          put(dir, "npcs/hollis.md", entity("npc", "hollis", "Hollis"));
          put(dir, "places/hollis.md", file("id: hollis\n"));
          const absent = campaign(null);
          put(absent, "npcs/hollis.md", entity("npc", "hollis", "Hollis"));
          expect(await once(dir, "history")).toEqual(
            await once(absent, "history"),
          );
        });
      });
    });
  });

  it("still refuses when the broken file is one the party may see", async () => {
    for (const path of ["characters/wren.md", "characters/tamsin.md"]) {
      const dir = campaign(null);
      put(dir, path, "---\nbardo: character\nid: [x\n---\n");
      for (const args of [["history"], ["brief"], ["time"], ["map"]]) {
        const r = await bardoIn(dir, ...args);
        expect(r.code, `${path} ${args.join(" ")}`).not.toBe(0);
        expect(r.stdout + r.stderr).toMatch(/BAD_FILE/);
      }
    }
  });

  it("still refuses when the party's own place is broken", async () => {
    const dir = campaign(null);
    rmSync(join(dir, "places/lantern-inn.md"));
    put(dir, "places/lantern-inn.md", "---\nbardo: place\nid: [x\n---\n");
    const r = await bardoIn(dir, "brief");
    expect(r.code).not.toBe(0);
  });

  it("names the file to the GM and no one else", async () => {
    const dir = campaign(BROKEN.badYaml as Broken);
    for (const args of [
      ["brief", "--gm"],
      ["scene", "--gm"],
    ]) {
      const r = await bardoIn(dir, ...args);
      expect(r.code, args.join(" ")).toBe(0);
      expect(r.stdout, args.join(" ")).toContain(NPC);
    }
    const check = await bardoIn(dir, "check", "--gm");
    expect(check.stdout).toContain(NPC);
    for (const args of [["brief"], ["history"], ["time"], ["check"]]) {
      const r = await bardoIn(dir, ...args);
      expect(r.stdout + r.stderr, args.join(" ")).not.toContain("stranger");
    }
  });
});
