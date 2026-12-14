import { cpSync, mkdirSync, writeFileSync } from "node:fs";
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

type Kind = "character" | "npc" | "place" | "thing" | "faction";
const FOLDER: Record<Kind, string> = {
  character: "characters",
  npc: "npcs",
  place: "places",
  thing: "things",
  faction: "factions",
};
const FOLDERS = [...Object.values(FOLDER), "factions"];
const KIND_OF: Record<string, Kind> = {
  characters: "character",
  npcs: "npc",
  places: "place",
  things: "thing",
  factions: "faction",
};

const file = (kind: Kind, id: string, name: string) =>
  `---\nbardo: ${kind}\nid: ${id}\nname: "${name}"\n${kind === "place" || kind === "faction" ? "" : "at: old-mill\n"}---\n\nText.\n`;
const broken = (kind: Kind, id: string, name: string) =>
  `---\nbardo: ${kind}\nid: ${id}\nname: "${name}"\nat: [old-mill\n---\n\nText.\n`;

const base = (breaking: Subject | null = null) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  for (const args of [
    ["module", "on", "exploration"],
    ["time", "advance", "2h"],
    ["add", "npc", "Bob"],
  ])
    expect(bardoBin(dir, args).code).toBe(0);
  put(dir, "npcs/zed.md", file("npc", "zed", "Zed Hidden"));
  if (breaking !== null)
    put(
      dir,
      `${breaking.folder}/${breaking.id}.md`,
      broken(KIND_OF[breaking.folder] as Kind, breaking.id, "Broken Original"),
    );
  return dir;
};

interface Subject {
  readonly label: string;
  readonly id: string;
  readonly folder: string;
}
const SUBJECTS: readonly Subject[] = [
  { label: "fresh id", id: "zed", folder: "npcs" },
  { label: "party-known npc", id: "hollis", folder: "npcs" },
  { label: "party character", id: "wren", folder: "characters" },
  { label: "party's place", id: "lantern-inn", folder: "places" },
];

const VIEWS: readonly string[][] = [
  ["check"],
  ["scene"],
  ["scene", "--as", "wren"],
  ["brief"],
  ["history"],
  ["search", "Text"],
  ["time"],
  ["map"],
];

const once = async (dir: string, args: readonly string[]) => {
  const plain = await bardoIn(dir, ...args);
  const json = await bardoIn(dir, "--json", ...args);
  return {
    code: [plain.code, json.code],
    text: plain.stdout + plain.stderr,
    json: (json.stdout + json.stderr).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "T"),
  };
};
const whole = async (dir: string) =>
  Object.fromEntries(
    await Promise.all(
      VIEWS.map(async (v) => [v.join(" "), await once(dir, v)]),
    ),
  );

/**
 * With nothing saying which kind the party knows an id as (not a party member, not where one
 * stands), two readable files of different kinds that share it are told apart by the fixed folder
 * order characters, npcs, places, things: a documented limit (docs/perception.md).
 */
const AMBIGUOUS = new Set(["hollis|characters|same name|readable|folder"]);

const NAMES: readonly [string, (id: string) => string][] = [
  ["sorting before", (id) => `a-${id}.md`],
  ["sorting before (copy)", (id) => `${id}-copy.md`],
  ["same name", (id) => `${id}.md`],
  ["sorting after", (id) => `${id}-z.md`],
];

describe("party check: a GM-only copy of an id leaves no trace", () => {
  const root = base();
  for (const s of SUBJECTS)
    describe(s.label, () => {
      for (const folder of FOLDERS)
        for (const [when, name] of NAMES) {
          if (folder === s.folder && when === "same name") continue;
          for (const state of ["readable", "broken"] as const)
            for (const kindFrom of ["folder", "original"] as const) {
              if (state === "broken" && kindFrom === "original") continue;
              const expected = AMBIGUOUS.has(
                [s.id, folder, when, state, kindFrom].join("|"),
              );
              const check = expected ? it.fails : it;
              check(
                `${folder}/ ${when}, ${state}, kind of its ${kindFrom}`,
                async () => {
                  const kind =
                    kindFrom === "folder"
                      ? (KIND_OF[folder] as Kind)
                      : (KIND_OF[s.folder] as Kind);
                  const text = (state === "readable" ? file : broken)(
                    kind,
                    s.id,
                    "Copy Name",
                  );
                  const withCopy = join(root, "..", `with-${Math.random()}`);
                  cpSync(root, withCopy, { recursive: true });
                  made.push(withCopy);
                  put(withCopy, `${folder}/${name(s.id)}`, text);
                  const plain = join(root, "..", `plain-${Math.random()}`);
                  cpSync(root, plain, { recursive: true });
                  made.push(plain);
                  expect(await whole(withCopy)).toEqual(await whole(plain));
                },
              );
            }
        }
    });
});

describe("party check: the party's own broken file is still reported beside a readable copy", () => {
  for (const s of SUBJECTS.filter(
    (x) => x.id === "wren" || x.id === "lantern-inn" || x.id === "hollis",
  ))
    describe(s.label, () => {
      const root = base(s);
      for (const folder of FOLDERS)
        for (const [when, name] of NAMES) {
          if (folder === s.folder && when === "same name") continue;
          it(`${folder}/ ${when}`, async () => {
            // an NPC the party knows only from play: its copies say they are NPCs, whatever the folder
            const kind =
              s.id === "hollis"
                ? (KIND_OF[s.folder] as Kind)
                : (KIND_OF[folder] as Kind);
            const text = file(kind, s.id, "Copy Name");
            const withCopy = join(root, "..", `with-${Math.random()}`);
            cpSync(root, withCopy, { recursive: true });
            made.push(withCopy);
            put(withCopy, `${folder}/${name(s.id)}`, text);
            const plain = join(root, "..", `plain-${Math.random()}`);
            cpSync(root, plain, { recursive: true });
            made.push(plain);
            const twin = await whole(plain);
            if (s.id !== "hollis")
              expect(twin.check?.text).toContain(`${s.folder}/${s.id}.md`);
            expect(await whole(withCopy)).toEqual(twin);
          });
        }
    });
});
