import {
  appendFileSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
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
  /** The build adds events, so a campaign without it differs in its revision. */
  readonly events?: boolean;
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

const QUEST = (owner: string) =>
  `\n## Mine\n<!-- quest:q9 personal open made:0 moved:0 at:0 owner:${owner} -->\nGoal: A goal.\nStakes: Some stakes.\n- [ ] A step\n`;
const append = (dir: string, path: string, text: string) =>
  put(dir, path, readFileSync(join(dir, path), "utf8") + text);

const TWIN_STRANGER: readonly Hidden[] = [
  HIDDEN[0] as Hidden,
  HIDDEN[0] as Hidden,
];
SCENARIOS.questOwner = {
  codes: ["UNKNOWN_REFERENCE"],
  variants: TWIN_STRANGER,
  build: (dir, v, i) => {
    if (i === 0) put(dir, `npcs/${v.id}.md`, file(v.kind, v.id, v.name));
    append(dir, "story/quests.md", QUEST(v.id));
  },
};
SCENARIOS.knowledgeBadFile = {
  codes: ["BAD_FILE", "UNKNOWN_HOLDER", "HAND_EDIT"],
  variants: HIDDEN,
  build: (dir, v) => {
    put(dir, `${v.folder}/${v.id}.md`, file(v.kind, v.id, v.name));
    put(dir, `knowledge/${v.id}.md`, `Notes about ${v.name}.\n`);
  },
};
SCENARIOS.knowledgeUnknownHolder = {
  codes: ["UNKNOWN_HOLDER"],
  variants: TWIN_STRANGER,
  build: (dir, v, i) => {
    if (i === 0) put(dir, `places/${v.id}.md`, file("place", v.id, v.name));
    put(
      dir,
      `knowledge/${v.id}.md`,
      `# What ${v.id} knows\n<!-- bardo:knowledge v1 holder:${v.id} -->\n\n`,
    );
  },
};
SCENARIOS.threadAbout = {
  codes: ["UNKNOWN_REFERENCE"],
  variants: HIDDEN.slice(0, 2),
  build: (dir, v) =>
    put(
      dir,
      "story/threads/th1.md",
      `# Thread th1\n<!-- bardo:thread v1 id:th1 open made:0 moved:0 at:0 about:${v.id} -->\n\nText: Something.\n`,
    ),
};

SCENARIOS.hiddenTable = {
  codes: ["BAD_TABLE", "BAD_FILE", "NOT_AN_ENTITY"],
  variants: [
    { folder: "tables", kind: "table", id: "cult-cell", name: "Cult Cell" },
    { folder: "tables", kind: "table", id: "raven-nest", name: "Raven Nest" },
  ],
  build: (dir, v) =>
    put(
      dir,
      `tables/${v.id}.md`,
      `\n---\nbardo: table\nid: ${v.id}\nname: ${v.name}\ngm: true\n---\n- a\n- b\n`,
    ),
};
SCENARIOS.hiddenNameClash = {
  codes: ["HIDDEN_NAME_COMMON", "HIDDEN_NAME_SHARED"],
  variants: [
    { folder: "npcs", kind: "npc", id: "veiled-woman", name: "Bell" },
    { folder: "npcs", kind: "npc", id: "veiled-woman", name: "Bell" },
  ],
  build: (dir, v, i) => {
    if (i === 0)
      put(
        dir,
        `npcs/${v.id}.md`,
        file(v.kind, v.id, v.name, 'shown_as: "a tall figure"\n'),
      );
  },
};
SCENARIOS.secretCollides = {
  codes: ["SECRET_COLLIDES"],
  variants: NPC_ONLY,
  build: (dir, v) =>
    put(
      dir,
      `npcs/${v.id}.md`,
      file(v.kind, v.id, v.name, 'secret:\n  at: "Wren"\n'),
    ),
};
SCENARIOS.stoppedCommand = {
  codes: ["PENDING_RECOVERY"],
  events: true,
  variants: NPC_ONLY,
  build: (dir, v) => {
    const r = bardoBin(
      dir,
      ["add", "npc", v.name, "--shown-as", "a tall figure"],
      { BARDO_TESTING: "1", BARDO_TEST_FAULT: "journal" },
    );
    expect(r.code).toBe(86);
  },
};

const LINKED: readonly Hidden[] = [
  "npcs",
  "factions",
  "places",
  "things",
  "knowledge",
  "tables",
  "story/threads",
  "story/clues",
].map((folder) => ({ folder, kind: "npc", id: "ghost", name: "Ghost" }));
// a real file outside every campaign: a link to a path that does not exist reads as no file at all
const OUTSIDE = join(tempDir("bardo-outside-"), "outside.md");
writeFileSync(OUTSIDE, "not a campaign file\n");
afterAll(() => cleanup(dirname(OUTSIDE)));
SCENARIOS.refusedLink = {
  codes: ["BAD_FILE"],
  variants: LINKED,
  build: (dir, v) => {
    mkdirSync(join(dir, v.folder), { recursive: true });
    symlinkSync(OUTSIDE, join(dir, v.folder, `${v.id}.md`));
  },
};
SCENARIOS.twoHidden = {
  codes: ["BAD_FILE", "BAD_TABLE", "DUPLICATE_ID", "ID_MISMATCH"],
  variants: HIDDEN.slice(0, 3),
  build: (dir, v) => {
    SCENARIOS.notEntity?.build(dir, v, 0);
    SCENARIOS.hiddenTable?.build(dir, v, 0);
    SCENARIOS.idMismatch?.build(dir, v, 0);
  },
};
const FACTIONS: readonly [string, string][] = [
  ["cabal-x", "Cabal Ex"],
  ["pale-court", "Pale Court"],
];
const handEdited = (act: "edit" | "delete"): Scenario => ({
  codes: ["HAND_EDIT"],
  events: true,
  variants: [HIDDEN[1] as Hidden, HIDDEN[1] as Hidden],
  build: (dir, _v, i) => {
    bardoBin(dir, ["module", "on", "factions"]);
    for (const [id, name] of FACTIONS) {
      const r = bardoBin(dir, ["add", "faction", name, "--id", id, "--gm"]);
      expect(r.stderr).toBe("");
    }
    for (const [id] of FACTIONS) {
      const path = join(dir, "factions", `${id}.md`);
      if (i > 0) continue;
      if (act === "edit")
        writeFileSync(path, `${readFileSync(path, "utf8")}\nx\n`);
      else rmSync(path);
    }
  },
});
SCENARIOS.tornLog = {
  codes: ["BAD_LOG"],
  events: true,
  variants: [HIDDEN[1] as Hidden, HIDDEN[1] as Hidden],
  build: (dir, _v, i) => {
    bardoBin(dir, ["module", "on", "factions"]);
    if (i === 0) {
      const r = bardoBin(dir, [
        "add",
        "faction",
        "Cabal Ex",
        "--id",
        "cabal-x",
        "--gm",
      ]);
      expect(r.stderr).toBe("");
    }
    appendFileSync(join(dir, ".bardo/events.jsonl"), '{"seq":');
  },
};
SCENARIOS.handEdited = handEdited("edit");
SCENARIOS.handDeleted = handEdited("delete");
SCENARIOS.stoppedEdited = {
  codes: ["PENDING_RECOVERY", "RECOVERY_CONFLICT"],
  events: true,
  variants: NPC_ONLY,
  build: (dir, v, i) => {
    const before = new Set(readdirSync(join(dir, "npcs")));
    const r = bardoBin(
      dir,
      ["add", "npc", v.name, "--shown-as", "a tall figure"],
      { BARDO_TESTING: "1", BARDO_TEST_FAULT: "files" },
    );
    expect(r.code).toBe(86);
    if (i === 1) {
      for (const f of readdirSync(join(dir, "npcs")))
        if (!before.has(f)) appendFileSync(join(dir, "npcs", f), "\nedited\n");
    }
  },
};

const NPC = HIDDEN[0] as Hidden;
const reAt = (dir: string, path: string, at: string) =>
  put(
    dir,
    path,
    readFileSync(join(dir, path), "utf8").replace(/^at: .*$/m, `at: ${at}`),
  );
SCENARIOS.rollsTwin = {
  codes: ["BAD_FILE"],
  events: true,
  variants: [NPC, NPC, NPC],
  build: (dir, v, i) => {
    expect(bardoBin(dir, ["roll", "1d6", "--reason", "x"]).code).toBe(0);
    const valid = file(v.kind, "mara-venn", "Mara Venn");
    if (i === 0)
      put(
        dir,
        "npcs/mara-venn.md",
        valid.replace("at: old-mill", "at: [old-mill"),
      );
    else put(dir, "npcs/mara-venn.md", valid);
    if (i === 2) put(dir, "npcs/mara-venn-2.md", valid);
  },
};

const SOLO = new Set([
  "rollsTwin",
  "tornLog",
  "stoppedCommand",
  "stoppedEdited",
  "handEdited",
  "handDeleted",
  "twoHidden",
  "refusedLink",
]);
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
  "LOG_NEARLY_FULL",
  "LANGUAGE_SEED_UNFROZEN",
  "ORACLE_TABLE_MISSING",
  "PACK_LACKS_GOOD",
  "PEOPLE_NAMES_NOTHING",
  "REROLL",
  "ROLL_NOT_LOGGED",
  "ROLL_WITHOUT_EVENT",
  "ROLL_WITHOUT_REASON",
  "RULE_PENDING",
  "TOO_MANY_ENTITIES",
  "UNKNOWN_MODULE",
  "UNKNOWN_RULE",
];

const SAFE_SHOWN = [
  "ALREADY_FOUND",
  "GUIDE_STALE",
  "KNOWLEDGE_FULL",
  "LIMITS_UNREADABLE",
  "LOG_BEHIND_STATE",
  "MAIN_QUEST_EXISTS",
  "MODULE_NEEDS",
  "MODULE_STALE",
  "NO_MAIN_QUEST",
  "POINTER_MISSING",
  "QUEST_DEADLINE_NEAR",
  "QUEST_DEADLINE_PASSED",
  "QUEST_NO_NEXT_STEP",
  "QUEST_STALLED",
  "SECRET_INVALID",
  "SECRET_PLACE_OFF",
  "SESSION_ZERO_MISMATCH",
  "SESSION_ZERO_MISSING",
  "SETUP_PENDING",
  "SETUP_STATE_MISMATCH",
  "STATE_EDITED",
  "THREAD_STALLED",
  "UNDO_EDITED",
];

const run = async (scenario: Scenario, v: Hidden, i: number) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  scenario.build(dir, v, i);
  const text = await bardoIn(dir, "check");
  const json = await bardoIn(dir, "check", "--json");
  const gm = await bardoIn(dir, "check", "--gm", "--json");
  const fix = await bardoIn(dir, "check", "--fix");
  const accept = await bardoIn(dir, "check", "--accept");
  return {
    codes: [text.code, json.code, fix.code, accept.code],
    text: text.stdout,
    json: JSON.stringify(json.json),
    gm: gm.stdout,
    fix: (fix.stdout + fix.stderr).replace(/\d{4}-\d\d-\d\dT[\d-]+Z/g, "T"),
    accept: accept.stdout + accept.stderr,
  };
};

describe("check's party view and entity files the party does not know", () => {
  it("every code in every module that feeds check's report has a case here or a reason", () => {
    const read = (rel: string) =>
      readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
    const emitted = new Set(
      [
        "core/src/commands/check.ts",
        "core/src/commands/quest.ts",
        "core/src/commands/thread.ts",
        "core/src/commands/setup.ts",
        "core/src/story/clocks.ts",
        "cli/src/commands/check.ts",
        "cli/src/recovery.ts",
      ].flatMap((rel) =>
        [
          ...read(rel).matchAll(
            /(?:code: |issue\(\s*(?:null|q),\s*|issue\(\s*|warn\(\s*|err\(\s*|push\(\s*)"([A-Z][A-Z_]{3,})"/g,
          ),
        ].map((m) => m[1]),
      ),
    );
    const covered = new Set([
      ...Object.values(SCENARIOS).flatMap((s) => s.codes),
      ...PATH_GATED,
      ...NOT_ENTITY_FILES,
      ...SAFE_SHOWN,
    ]);
    expect([...emitted].filter((c) => c && !covered.has(c))).toEqual([]);
  });
  it("a campaign full of every kind of problem shows the party only allowed codes and paths", async () => {
    const dir = copyExample();
    made.push(join(dir, ".."));
    const hidden: string[] = [];
    for (const [label, scenario] of Object.entries(SCENARIOS)) {
      if (SOLO.has(label)) continue;
      const v = scenario.variants[0] as Hidden;
      scenario.build(dir, v, 0);
      hidden.push(v.id, v.name);
    }
    const r = await bardoIn(dir, "check", "--json");
    const data = (
      r.json as unknown as { data: { errors: unknown[]; warnings: unknown[] } }
    ).data;
    const issues = [...data.errors, ...data.warnings] as {
      code: string;
      path?: string;
    }[];
    expect(issues.length).toBeGreaterThanOrEqual(0);
    const okCode = new Set([
      "ENTITY_FILE_ISSUE",
      "HAND_EDIT",
      "BAD_TABLE",
      ...SAFE_SHOWN,
    ]);
    const okPath =
      /^(?:a campaign file|a GM-only table|a GM-only story file|bardo\.json|AGENTS\.md|CLAUDE\.md|GEMINI\.md|README\.md|\.bardo\/[^/]+|rules\/[^/]+|story\/(?:quests|session-zero|limits|players)\.md|story\/threads\/[^/]+\.md|tables\/[^/]+\.md|(?:characters|npcs)\/(?:wren|tamsin|hollis|hooded-pilgrim)\.md)$/;
    for (const i of issues) {
      expect(okCode.has(i.code), `${i.code} ${i.path}`).toBe(true);
      expect(
        i.path === undefined || okPath.test(i.path),
        `${i.code} ${i.path}`,
      ).toBe(true);
    }
    const said = JSON.stringify(r.json).toLowerCase();
    for (const h of hidden) expect(said).not.toContain(h.toLowerCase());
  });
  for (const [label, scenario] of Object.entries(SCENARIOS))
    it(
      `${label}: twins differing only in the GM-only entity give the same whole party output`,
      async () => {
        const outs = [];
        for (const [i, v] of scenario.variants.entries()) {
          const o = await run(scenario, v, i);
          expect(
            i > 0 || scenario.codes.some((c) => o.gm.includes(c)),
            `${label} ${v.kind}: ${o.gm}`,
          ).toBe(true);
          for (const s of [o.text, o.json, o.fix, o.accept]) {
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
        if (scenario.events !== true) {
          outs.push(
            await run(
              { ...scenario, build: () => {} },
              scenario.variants[0] as Hidden,
              0,
            ),
          );
        }
        for (const o of outs.slice(1)) {
          expect(o.codes).toEqual(outs[0]?.codes);
          expect(o.text).toEqual(outs[0]?.text);
          expect(o.json).toEqual(outs[0]?.json);
          expect(o.fix).toEqual(outs[0]?.fix);
          expect(o.accept).toEqual(outs[0]?.accept);
        }
      },
      120_000 * SLOW,
    );
  it(
    "a broken place the party's characters stand in keeps its error in the party view; one nothing names does not",
    async () => {
      const dir = copyExample();
      made.push(join(dir, ".."));
      const was = readFileSync(join(dir, "places/lantern-inn.md"), "utf8");
      put(dir, "places/lantern-inn.md", was.replace("name:", "name: [broken"));
      put(dir, "places/old-mill.md", "---\nbardo: place\nid: [old\n---\n");
      const party = await bardoIn(dir, "check", "--json");
      expect(party.code).toBe(2);
      expect(party.json).toMatchObject({
        data: {
          errors: [
            {
              code: "ENTITY_FILE_ISSUE",
              path: "places/lantern-inn.md",
            },
          ],
        },
      });
      expect(JSON.stringify(party.json)).not.toContain("old-mill");
      const gm = await bardoIn(dir, "check", "--gm");
      expect(gm.stdout).toContain("places/lantern-inn.md");
      expect(gm.stdout).toContain("places/old-mill.md");
    },
    60_000 * SLOW,
  );

  // the reviewer's repros, on the shipped example, whose files the party really sees
  const SALT_ROAD = new URL("../../../examples/the-salt-road", import.meta.url);
  const saltRoad = () => {
    const dir = join(tempDir(), "campaign");
    cpSync(SALT_ROAD, dir, { recursive: true });
    made.push(join(dir, ".."));
    return dir;
  };
  const saltFile = (dir: string) => {
    const f = readdirSync(join(dir, "things")).find((n) =>
      n.startsWith("salt-"),
    ) as string;
    return `things/${f}`;
  };
  const place = (id: string, extra = "") =>
    `---\nbardo: place\nid: ${id}\nname: "Ghost"\n${extra}---\n\nText.\n`;
  const SALT_CASES: Record<
    string,
    {
      readonly codes: readonly string[];
      readonly variants: readonly ((dir: string) => void)[];
    }
  > = {
    "salt in a hidden strongbox (absent, sound, broken)": {
      codes: ["UNKNOWN_REFERENCE"],
      variants: [
        (dir) => reAt(dir, saltFile(dir), "strongbox"),
        (dir) => {
          reAt(dir, saltFile(dir), "strongbox");
          put(
            dir,
            "things/strongbox.md",
            `---\nbardo: thing\nid: strongbox\nname: "Strongbox"\nat: greyford-crossing\ncapacity: 5\n---\n`,
          );
        },
        (dir) => {
          reAt(dir, saltFile(dir), "strongbox");
          put(
            dir,
            "things/strongbox.md",
            `---\nbardo: thing\nid: strongbox\nname: "Strongbox"\nat: greyford-crossing\ncapacity: [5\n---\n`,
          );
        },
      ],
    },
    "a personal quest of a character outside the party (owner shade, owner absent, no quest)":
      {
        codes: ["QUEST_STALLED"],
        variants: ["shade", "ghost", null].map((owner) => (dir: string) => {
          put(
            dir,
            "characters/shade.md",
            '---\nbardo: character\nid: shade\nname: "Shade"\nat: braesdaegard-aff5fa\n---\n',
          );
          if (owner !== null)
            appendFileSync(
              join(dir, "story/quests.md"),
              `\n## Shade's fear\n<!-- quest:q5e1ab0c7f3d2 personal open made:1 moved:1 at:0 owner:${owner} -->\nGoal: A goal.\nStakes: Some stakes.\n- [ ] A step\n`,
            );
          expect(bardoBin(dir, ["time", "advance", "8d"]).code).toBe(0);
        }),
      },
    "a broken visible rule and a hidden NPC named for a word of its message (Line, Haggle, none)":
      {
        codes: ["BAD_RULE"],
        variants: [
          ...["Line", "Haggle", null].map((name) => (dir: string) => {
            put(
              dir,
              "rules/haggle.md",
              readFileSync(join(dir, "rules/haggle.md"), "utf8").replace(
                "roll: 2d6+CHARM",
                "roll 2d6+CHARM",
              ),
            );
            if (name !== null)
              put(
                dir,
                "npcs/shade.md",
                `---\nbardo: npc\nid: shade\nname: "${name}"\nat: greyford-crossing\n---\n`,
              );
          }),
        ],
      },
    "a hand-edited undo image of a hidden event (edited, not)": {
      codes: ["UNDO_EDITED"],
      variants: [true, false].map((edit) => (dir: string) => {
        expect(bardoBin(dir, ["record", "Oda waits."]).code).toBe(0);
        expect(bardoBin(dir, ["clock", "add", "Hid", "4", "--gm"]).code).toBe(
          0,
        );
        if (!edit) return;
        const dirOf = join(dir, ".bardo/undo");
        const last = readdirSync(dirOf)
          .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
          .at(-1) as string;
        const blob = JSON.parse(readFileSync(join(dirOf, last), "utf8"));
        blob.state.before.clock += 9;
        writeFileSync(join(dirOf, last), JSON.stringify(blob));
      }),
    },
    "a state edit with and without a hidden event after it (neutral wording)": {
      codes: ["STATE_EDITED"],
      variants: [false, true].map((hiddenAfter) => (dir: string) => {
        expect(bardoBin(dir, ["time", "advance", "10m"]).code).toBe(0);
        const file = join(dir, ".bardo/state.json");
        const st = JSON.parse(readFileSync(file, "utf8"));
        writeFileSync(file, JSON.stringify({ ...st, clock: st.clock + 7 }));
        if (hiddenAfter)
          expect(bardoBin(dir, ["clock", "add", "Hid", "4", "--gm"]).code).toBe(
            0,
          );
      }),
    },
    "a party character file that does not read (no warning on the visible path)":
      {
        codes: ["BAD_FILE"],
        variants: [
          (dir) =>
            put(
              dir,
              "characters/oda.md",
              "---\nbardo: character\nid: [oda\n---\n",
            ),
        ],
      },
    "brannoc at ghost-town (absent, sound, broken)": {
      codes: ["UNKNOWN_REFERENCE"],
      variants: [
        (dir) => reAt(dir, "npcs/brannoc.md", "ghost-town"),
        (dir) => {
          reAt(dir, "npcs/brannoc.md", "ghost-town");
          put(dir, "places/ghost-town.md", place("ghost-town"));
        },
        (dir) => {
          reAt(dir, "npcs/brannoc.md", "ghost-town");
          put(dir, "places/ghost-town.md", place("ghost-town", "exits: [x\n"));
        },
      ],
    },
    "a hidden place reached by exit --gm (sound, broken)": {
      codes: ["BAD_FILE"],
      variants: [
        (dir) => {
          bardoBin(dir, ["module", "on", "exploration"]);
          const r = bardoBin(dir, [
            "add",
            "place",
            "Crypt Below",
            "--id",
            "crypt-below",
          ]);
          expect(r.code, r.stderr).toBe(0);
          const e = bardoBin(dir, [
            "exit",
            "greyford-crossing",
            "crypt-below",
            "--minutes",
            "5",
            "--gm",
          ]);
          expect(e.code, e.stderr).toBe(0);
          put(
            dir,
            "places/crypt-below.md",
            place("crypt-below", "exits: [x\n"),
          );
        },
        (dir) => {
          bardoBin(dir, ["module", "on", "exploration"]);
          expect(
            bardoBin(dir, [
              "add",
              "place",
              "Crypt Below",
              "--id",
              "crypt-below",
            ]).code,
          ).toBe(0);
          expect(
            bardoBin(dir, [
              "exit",
              "greyford-crossing",
              "crypt-below",
              "--minutes",
              "5",
              "--gm",
            ]).code,
          ).toBe(0);
        },
      ],
    },
  };
  for (const [label, c] of Object.entries(SALT_CASES))
    it(
      `${label}: the party's whole output is the same, and --gm names the problem`,
      async () => {
        const outs = [];
        for (const [i, build] of c.variants.entries()) {
          const dir = saltRoad();
          build(dir);
          const gm = await bardoIn(dir, "check", "--gm");
          const text = await bardoIn(dir, "check");
          const json = await bardoIn(dir, "check", "--json");
          const fix = await bardoIn(dir, "check", "--fix");
          const accept = await bardoIn(dir, "check", "--accept");
          if (i === 0)
            expect(
              c.codes.some((x) => gm.stdout.includes(x)),
              gm.stdout,
            ).toBe(true);
          outs.push({
            codes: [text.code, json.code, fix.code, accept.code],
            text: text.stdout,
            json: JSON.stringify(json.json),
            fix: (fix.stdout + fix.stderr).replace(
              /\d{4}-\d\d-\d\dT[\d-]+Z/g,
              "T",
            ),
            accept: accept.stdout + accept.stderr,
          });
        }
        for (const o of outs.slice(1)) expect(o).toEqual(outs[0]);
      },
      120_000 * SLOW,
    );
  it("a party character file that does not read is reported on its own path, and nothing else of it", async () => {
    const dir = saltRoad();
    put(dir, "characters/oda.md", "---\nbardo: character\nid: [oda\n---\n");
    const party = await bardoIn(dir, "check", "--json");
    expect(party.code).toBe(2);
    expect(party.json).toMatchObject({
      data: {
        errors: [{ code: "ENTITY_FILE_ISSUE", path: "characters/oda.md" }],
      },
    });
  });
});
