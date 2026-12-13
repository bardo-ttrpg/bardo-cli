import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoBin, bardoIn, cleanup, copyExample } from "./helpers.ts";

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
  badId: {
    path: NPC,
    text: entity("npc", "Bad Id!", "Stranger Mara"),
  },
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

  describe("a duplicate id", () => {
    const COPY = entity("place", "lantern-inn", "Dup Inn");
    for (const folder of ["npcs", "things"])
      it(`skips the file the party may not see (in ${folder}/)`, async () => {
        const dir = campaign(null);
        put(dir, `${folder}/dup-inn.md`, COPY);
        for (const args of [...VIEWS, ["scene"]]) {
          const a = await whole(twin(), ...args);
          expect(a.code[0], args.join(" ")).toBe(0);
          expect(await whole(dir, ...args), args.join(" ")).toEqual(a);
        }
        const check = await bardoIn(dir, "check", "--gm");
        expect(check.stdout).toContain("DUPLICATE_ID");
        const scene = await bardoIn(dir, "scene");
        expect(scene.stdout).toContain("The Lantern Inn");
        expect(scene.stdout).not.toContain("Dup Inn");
      });
    describe("a file named for the id, GM-only, beside the party's copy of it", () => {
      const HIDDEN = "npcs/ghost-mill.md";
      const pair = (withHidden: boolean) => {
        const dir = campaign(null);
        put(
          dir,
          "places/lantern-inn.md",
          entity("place", "ghost-mill", "Mill"),
        );
        if (withHidden)
          put(dir, HIDDEN, entity("npc", "ghost-mill", "Mill Ghost"));
        return dir;
      };
      const files = (dir: string) =>
        new Map(
          (readdirSync(dir, { recursive: true }) as string[])
            .filter((f) => /\.(md|json|jsonl)$/.test(f))
            .map((f) => [f, readFileSync(join(dir, f), "utf8")] as const),
        );
      const changed = (
        before: Map<string, string>,
        after: Map<string, string>,
      ) =>
        [...after]
          .filter(([f, t]) => before.get(f) !== t)
          .map(([f]) => f)
          .sort();
      const run = async (dir: string, args: string[]) => {
        const before = files(dir);
        const r = await bardoIn(dir, ...args);
        const out = (r.stdout + r.stderr).replace(
          /\d{4}-\d\d-\d\dT[\d:.]+Z/g,
          "T",
        );
        return { code: r.code, out, changed: changed(before, files(dir)) };
      };
      const CHANGES: readonly string[][] = [
        ["set", "ghost-mill", "grit=3"],
        ["condition", "ghost-mill", "add", "prone"],
        ["roll", "1d6", "--reason", "x", "--target", "ghost-mill"],
        ["roll", "1d6", "--reason", "x", "--vs", "ghost-mill"],
      ];
      for (const args of CHANGES)
        it(`${args.slice(0, 2).join(" ")} acts as without the GM-only file`, async () => {
          const a = await run(pair(false), args);
          const dir = pair(true);
          const hidden = readFileSync(join(dir, HIDDEN), "utf8");
          const b = await run(dir, args);
          expect(b).toEqual(a);
          expect(readFileSync(join(dir, HIDDEN), "utf8")).toBe(hidden);
        });
      for (const args of [
        ["brief", "--gm"],
        ["scene", "--gm"],
      ])
        it(`${args.join(" ")} is as it is without the fix`, async () => {
          const r = await bardoIn(pair(true), ...args);
          expect(r.code, args.join(" ")).toBe(0);
        });
      it("check --gm still reports the duplicate with both paths", async () => {
        const r = await bardoIn(pair(true), "check", "--gm");
        expect(r.stdout).toContain("DUPLICATE_ID");
        expect(r.stdout).toContain(HIDDEN);
        expect(r.stdout).toContain("places/lantern-inn.md");
      });
    });

    describe("party check", () => {
      const out = async (dir: string, ...args: string[]) => {
        const plain = await bardoIn(dir, "check", ...args);
        const json = await bardoIn(dir, "--json", "check", ...args);
        return {
          code: [plain.code, json.code],
          text: plain.stdout + plain.stderr,
          json: json.stdout + json.stderr,
        };
      };
      for (const [path, id, kind, mate] of [
        ["characters/dup-wren.md", "wren", "character", "characters/wren.md"],
        ["npcs/dup-inn.md", "lantern-inn", "place", "places/lantern-inn.md"],
        ["things/dup-inn.md", "lantern-inn", "place", "places/lantern-inn.md"],
      ] as const)
        it(`does not name a GM-only ${path} that repeats an id of the party's`, async () => {
          const dir = campaign(null);
          put(dir, path, entity(kind, id, "Dup"));
          const a = await out(twin());
          expect(await out(dir)).toEqual(a);
          const gm = await bardoIn(dir, "check", "--gm");
          expect(gm.stdout).toContain("DUPLICATE_ID");
          expect(gm.stdout).toContain(path);
          expect(gm.stdout).toContain(mate);
        });
    });

    it("still refuses when both files are ones the party may see", async () => {
      const dir = campaign(null);
      put(dir, "things/lantern-inn.md", COPY);
      for (const args of [["history"], ["brief"], ["time"], ["scene"]]) {
        const r = await bardoIn(dir, ...args);
        expect(r.code, args.join(" ")).not.toBe(0);
        expect(r.stdout + r.stderr).toMatch(/BAD_FILE/);
      }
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
