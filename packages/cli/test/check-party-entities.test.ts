import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

interface Hidden {
  readonly folder: string;
  readonly kind: string;
  readonly id: string;
  readonly name: string;
}
const HIDDEN: readonly Hidden[] = [
  { folder: "npcs", kind: "npc", id: "stranger", name: "Stranger Mara" },
  { folder: "factions", kind: "faction", id: "cabal-x", name: "Cabal Ex" },
  { folder: "places", kind: "place", id: "ghost-mill", name: "Ghost Mill" },
  { folder: "things", kind: "thing", id: "odd-coin", name: "Odd Coin" },
];
const NPC_ONLY: readonly Hidden[] = [
  { folder: "npcs", kind: "npc", id: "mara-venn", name: "Mara Venn" },
  { folder: "npcs", kind: "npc", id: "ned-ash", name: "Ned Ash" },
];

const file = (kind: string, id: string, name: string, extra = "") =>
  `---\nbardo: ${kind}\nid: ${id}\nname: "${name}"\n${kind === "faction" || kind === "place" ? "" : "at: old-mill\n"}${extra}---\n\nText.\n`;

interface Scenario {
  readonly codes: readonly string[];
  readonly variants: readonly Hidden[];
  readonly build: (dir: string, v: Hidden, i: number) => void;
}
const put = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};

const SCENARIOS: Record<string, Scenario> = {
  duplicate: {
    codes: ["DUPLICATE_ID", "FACTIONS_FOLDER"],
    variants: HIDDEN.filter((h) => h.folder !== "factions"),
    build: (dir, v) => {
      put(dir, `${v.folder}/${v.id}.md`, file(v.kind, v.id, v.name));
      put(
        dir,
        `${v.folder === "things" ? "places" : "things"}/${v.id}.md`,
        file(v.folder === "things" ? "place" : "thing", v.id, "Other"),
      );
    },
  },
  idMismatch: {
    codes: ["ID_MISMATCH"],
    variants: HIDDEN,
    build: (dir, v) =>
      put(dir, `${v.folder}/ghost-of-the-mill.md`, file(v.kind, v.id, v.name)),
  },
  notEntity: {
    codes: ["BAD_FILE", "NOT_AN_ENTITY", "FACTIONS_FOLDER"],
    variants: HIDDEN,
    build: (dir, v) =>
      put(dir, `${v.folder}/${v.id}.md`, `Notes about ${v.name}.\n`),
  },
  revealsName: {
    codes: ["ID_REVEALS_NAME", "SHOWN_AS_REVEALS_NAME"],
    variants: NPC_ONLY,
    build: (dir, v) =>
      put(
        dir,
        `npcs/${v.id}.md`,
        file(v.kind, v.id, v.name, 'shown_as: "a tall figure"\n'),
      ),
  },
  unhideable: {
    codes: ["SECRET_NOT_HIDEABLE"],
    variants: NPC_ONLY,
    build: (dir, v) =>
      put(
        dir,
        `npcs/${v.id}.md`,
        file(v.kind, v.id, v.name, 'secret:\n  k: "order"\n'),
      ),
  },
  unknownReference: {
    codes: ["UNKNOWN_REFERENCE", "BAD_LOCATION"],
    variants: HIDDEN.slice(1, 3),
    build: (dir, v, i) => {
      put(
        dir,
        "npcs/mole.md",
        file("npc", "mole", "Mole").replace("old-mill", v.id),
      );
      if (i === 0)
        put(dir, `${v.folder}/${v.id}.md`, file(v.kind, v.id, v.name));
    },
  },
  containerLoop: {
    codes: ["CONTAINER_LOOP"],
    variants: HIDDEN.slice(0, 2),
    build: (dir, v) => {
      put(
        dir,
        `things/${v.id}.md`,
        file("thing", v.id, v.name).replace("old-mill", `${v.id}-b`),
      );
      put(
        dir,
        `things/${v.id}-b.md`,
        file("thing", `${v.id}-b`, "B").replace("old-mill", v.id),
      );
    },
  },
  danglingExit: {
    codes: ["DANGLING_EXIT", "BAD_EXIT"],
    variants: HIDDEN.slice(0, 2),
    build: (dir, v) =>
      put(
        dir,
        `places/${v.id}.md`,
        file(
          "place",
          v.id,
          v.name,
          `exits:\n  - ${v.folder === "npcs" ? "stranger" : "nowhere"}-gone: 5\n`,
        ),
      ),
  },
};

const PATH_GATED = [
  "BAD_ID",
  "BAD_ROUTINE",
  "BAD_WORLD_FILE",
  "CONTAINER_OVERFULL",
  "HAND_EDIT",
  "HIDDEN_NAME",
  "NAME_IN_PROSE",
  "NESTED_TOO_DEEP",
  "SECRET_IN_PROSE",
  "SECRET_NOW_UNHIDEABLE",
  "SECRET_SHOWN_IN_PROSE",
  "SECRET_TONGUE",
  "SECRET_TOO_SHORT",
  "UNKNOWN_HOLDER",
  "UNKNOWN_TERRAIN",
  "UNKNOWN_WAY_KIND",
  "WORLD_PLACE_MISSING",
  "WRONG_FOLDER",
];
const NOT_ENTITY_FILES = [
  "AGENT_FILE_NAME",
  "BAD_CALENDAR",
  "BAD_CAMPAIGN",
  "BAD_HISTORY",
  "BAD_LOG",
  "BAD_PACK",
  "BAD_PARTY",
  "BAD_RULE",
  "BAD_TABLE",
  "CHECK_CHANGED",
  "EVENTS_MISSING",
  "LABELLED_REPEAT",
  "LANGUAGE_SEED_UNFROZEN",
  "ORACLE_TABLE_MISSING",
  "PACK_LACKS_GOOD",
  "PEOPLE_NAMES_NOTHING",
  "REROLL",
  "ROLL_NOT_LOGGED",
  "ROLL_WITHOUT_EVENT",
  "ROLL_WITHOUT_REASON",
  "TOO_MANY_ENTITIES",
  "UNKNOWN_MODULE",
  "UNKNOWN_RULE",
];

const run = async (scenario: Scenario, v: Hidden, i: number) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  scenario.build(dir, v, i);
  const text = await bardoIn(dir, "check");
  const json = await bardoIn(dir, "check", "--json");
  const gm = await bardoIn(dir, "check", "--gm", "--json");
  return { text: text.stdout, json: JSON.stringify(json.json), gm: gm.stdout };
};

describe("check's party view and entity files the party does not know", () => {
  it("every code check can emit has a case here or a reason", () => {
    const src = readFileSync(
      new URL("../../core/src/commands/check.ts", import.meta.url),
      "utf8",
    );
    const emitted = new Set(
      [...src.matchAll(/(?:warn|err)\(\s*"([A-Z_]+)"/g)].map((m) => m[1]),
    );
    const covered = new Set([
      ...Object.values(SCENARIOS).flatMap((s) => s.codes),
      ...PATH_GATED,
      ...NOT_ENTITY_FILES,
    ]);
    expect([...emitted].filter((c) => c && !covered.has(c))).toEqual([]);
  });
  for (const [label, scenario] of Object.entries(SCENARIOS))
    it(
      `${label}: twins differing only in the GM-only entity give the same whole party output`,
      async () => {
        const outs = [];
        for (const [i, v] of scenario.variants.entries()) {
          const o = await run(scenario, v, i);
          expect(
            scenario.codes.some((c) => o.gm.includes(c)),
            `${label} ${v.kind}: ${o.gm}`,
          ).toBe(true);
          for (const s of [o.text, o.json]) {
            for (const w of [v.id, v.name, v.name.split(" ")[0] ?? ""])
              expect(s.toLowerCase()).not.toContain(w.toLowerCase());
            expect(s).not.toContain(
              v.folder === "npcs"
                ? "npcs/"
                : v.folder === "factions"
                  ? "factions/"
                  : "ghost-of",
            );
          }
          outs.push(o);
        }
        for (const o of outs.slice(1)) {
          expect(o.text).toEqual(outs[0]?.text);
          expect(o.json).toEqual(outs[0]?.json);
        }
      },
      120_000 * SLOW,
    );
});
