import { describe, expect, it } from "vitest";
import {
  checkCampaign,
  isTrackedPath,
  refusedShown,
  TRACKED_FOLDERS,
} from "../src/commands/check.ts";
import { storyIssues } from "../src/commands/thread.ts";
import { sha256Hex } from "../src/hash.ts";
import { type DiceLine, type EventLine, parseLog } from "../src/log/events.ts";
import type { SeenEvent } from "../src/sight/sight.ts";
import { defaultEngine } from "../src/state.ts";

const file = (path: string, text: string) => ({
  path,
  text,
  hash: sha256Hex(text),
});
const config = JSON.stringify({
  bardo: 1,
  name: "T",
  party: ["wren"],
  dice: null,
  style: { tone: null, narration: null },
});
const wren = '---\nbardo: character\nid: wren\nname: "Wren"\nat: inn\n---\n';
const inn = '---\nbardo: place\nid: inn\nname: "Inn"\nexits:\n  - road\n---\n';
const noLogs = {
  events: parseLog<EventLine>("", () => null),
  dice: parseLog<DiceLine>("", () => null),
};
const codes = (
  r: ReturnType<typeof checkCampaign>,
  kind: "errors" | "warnings",
) => r[kind].map((i) => i.code).sort();

describe("check", () => {
  it("passes a sound campaign; before any event its files are the baseline, not hand edits", () => {
    const files = [
      file("characters/wren.md", wren),
      file("places/inn.md", inn),
    ];
    const r = checkCampaign({ configText: config, files, ...noLogs });
    expect(r.errors).toEqual([]);
    expect(codes(r, "warnings")).toEqual(["DANGLING_EXIT"]);
    expect(r.counts.entities).toBe(2);
    // once an event exists, a file no event wrote or adopted is a hand edit
    const event = JSON.stringify({
      v: 1,
      seq: 1,
      id: "ev-1",
      ts: "",
      minute: 0,
      command: "roll",
      summary: "",
      data: {},
      files: [{ path: "places/inn.md", before: null, after: sha256Hex(inn) }],
      rolls: [],
      undoes: null,
      undoable: true,
    });
    const later = checkCampaign({
      configText: config,
      files,
      events: parseLog(event, (l) => JSON.parse(l) as EventLine),
      dice: noLogs.dice,
    });
    expect(later.handEdits.map((h) => h.path)).toEqual(["characters/wren.md"]);
  });
  it("finds broken files, references, duplicates, party members and leaked secrets", () => {
    const ide =
      '---\nbardo: npc\nid: ide\nname: "Ide"\nshown_as: "a pilgrim"\nat: nowhere\nsecret:\n  carries: "the cellar key"\n---\nIde holds the cellar key.\n';
    const r = checkCampaign({
      configText: config.replace('"wren"', '"ghost"'),
      files: [
        file("characters/wren.md", wren),
        file("characters/wren-copy.md", wren),
        file("npcs/ide.md", ide),
        file(
          "places/inn.md",
          "---\nbardo: place\nid: inn\nfacts:\n  x: bad\n---\n",
        ),
        file("things/note.md", "# Just a note\n"),
        file("knowledge/wren.md", "garbage"),
      ],
      ...noLogs,
    });
    // wren's at: inn names a place whose file does not parse: its BAD_FILE says so, once (#75)
    expect(codes(r, "errors")).toEqual([
      "BAD_FILE",
      "BAD_FILE",
      "BAD_PARTY",
      "DUPLICATE_ID",
      "UNKNOWN_REFERENCE",
    ]);
    expect(codes(r, "warnings")).toEqual(
      expect.arrayContaining([
        "NAME_IN_PROSE",
        "NOT_AN_ENTITY",
        "SECRET_IN_PROSE",
        "ID_MISMATCH",
      ]),
    );
  });
  // Review r3 F4: a short secret repeated in prose is warned about, and a 1-character secret,
  // which cannot be redacted, gets SECRET_TOO_SHORT. Numbers and booleans are never searched for
  // (issue #67, review m2 r2 R7), so they are SECRET_NOT_HIDEABLE wherever they appear.
  it("warns about short secrets in prose, about number and boolean ones it cannot search, and refuses 1-character secrets", () => {
    const npc = (id: string, secret: string, prose: string) =>
      file(
        `npcs/${id}.md`,
        `---\nbardo: npc\nid: ${id}\nname: "${id}"\nsecret:\n${secret}\n---\n${prose}\n`,
      );
    const r = checkCampaign({
      configText: config,
      files: [
        file("characters/wren.md", wren),
        npc("a", '  code: "XY"', "The code is XY."),
        npc("b", "  pin: 42", "Pin 42."),
        npc("c", "  spy: true", "The answer is true."),
        npc("d", '  code: "XY"\n  pin: 42', "Nothing: XYZ, 420, 4.42."),
        npc("e", '  initial: "Q"', "Q."),
        npc("f", "  digit: 7", "Fine."),
      ],
      ...noLogs,
    });
    const at = (code: string) =>
      r.warnings.filter((w) => w.code === code).map((w) => w.path);
    expect(at("SECRET_IN_PROSE")).toEqual(["npcs/a.md"]);
    expect(at("SECRET_NOT_HIDEABLE")).toEqual([
      "npcs/b.md",
      "npcs/c.md",
      "npcs/d.md",
      "npcs/f.md",
    ]);
    // Review r4 P2: a 1-character secret is an error the agent must fix, not a warning.
    expect(at("SECRET_TOO_SHORT")).toEqual([]);
    expect(
      r.errors.filter((e) => e.code === "SECRET_TOO_SHORT").map((e) => e.path),
    ).toEqual(["npcs/e.md"]); // f's 7 is a number: hidden by its key, not too short
    const messages = [...r.warnings, ...r.errors]
      .map((w) => w.message)
      .join("\n");
    for (const v of ["XY", "42", "Q"]) expect(messages).not.toContain(v);
  });
  // Issue #68: a secret value joined to text of a script without spaces (Korean particle) is not
  // hidden by player views, so check warns SECRET_SHOWN_IN_PROSE; a spaced version is hidden.
  it("warns when a secret is joined to text of a script without spaces, which player views do not hide (#68)", () => {
    const npc = (id: string, secret: string, prose: string) =>
      file(
        `npcs/${id}.md`,
        `---\nbardo: npc\nid: ${id}\nname: "${id}"\nsecret:\n${secret}\n---\n${prose}\n`,
      );
    const r = checkCampaign({
      configText: config,
      files: [
        file("characters/wren.md", wren),
        npc("k", '  word: "지수"', "그는 지수를 안다."),
        npc("s", '  word: "지수"', "그는 지수 를 안다."),
        npc("n", '  word: "지수"', "Nothing here."),
        npc("j", '  word: "Ide"', "Fine.\n日本語Ideです。"),
        // whole on one line, joined on another: both warnings, each with its own line
        npc("b", '  word: "지수"', "그는 지수 를 안다.\n지수를 보았다."),
        // whole and joined on the same line: the joined one still shows
        npc("m", '  word: "지수"', "지수 는 안다 지수를 본다."),
      ],
      ...noLogs,
    });
    const at = (code: string) =>
      r.warnings.filter((w) => w.code === code).map((w) => w.path);
    expect(at("SECRET_SHOWN_IN_PROSE")).toEqual([
      "npcs/k.md",
      "npcs/j.md",
      "npcs/b.md",
      "npcs/m.md",
    ]);
    expect(at("SECRET_IN_PROSE")).toEqual([
      "npcs/s.md",
      "npcs/b.md",
      "npcs/m.md",
    ]);
    const shown = r.warnings.find(
      (w) => w.code === "SECRET_SHOWN_IN_PROSE" && w.path === "npcs/b.md",
    );
    // the line in the file (7 header lines, then the prose), never the value
    expect(shown?.message).toContain("(line 9)");
    expect(shown?.message).not.toContain("지수");
  });
  // Owner decision 2026-11-18: the player may read check's output, so its messages quote no
  // secret value, GM-only text, id or unlearned name; only codes, paths and line numbers.
  it("never quotes secrets, GM-only text, ids or names in its messages", () => {
    const umbra =
      '---\nbardo: npc\nid: duchess-umbra\nname: "Duchess Umbra"\nshown_as: "a guest"\nat: vault-of-umbra\nsecret:\n  password: "BLUE_SENTINEL"\n---\nDuchess Umbra says BLUE_SENTINEL.\n\n## GM only\n\nGM_SENTINEL\n';
    const r = checkCampaign({
      configText: config.replace('"wren"', '"duchess-umbra"'),
      files: [
        file("characters/wren.md", wren),
        file("npcs/umbra.md", umbra),
        file(
          "npcs/umbra-copy.md",
          umbra.replace("Duchess Umbra says BLUE_SENTINEL.", ""),
        ),
        file("places/inn.md", inn.replace("road", "secret-road")),
        file(
          "npcs/broken.md",
          '---\nbardo: npc\nid: broken\nsecret:\n  traitor-key: "x"\n  traitor-key: "y"\n---\n',
        ),
        file(
          "knowledge/duchess-umbra.md",
          "<!-- bardo:knowledge v1 holder:wren -->\n",
        ),
      ],
      ...noLogs,
    });
    const messages = [...r.errors, ...r.warnings]
      .map((i) => i.message)
      .join("\n");
    expect(codes(r, "warnings")).toEqual(
      expect.arrayContaining([
        "NAME_IN_PROSE",
        "SECRET_IN_PROSE",
        "DANGLING_EXIT",
        "ID_MISMATCH",
      ]),
    );
    expect(codes(r, "errors")).toEqual(
      expect.arrayContaining([
        "BAD_PARTY",
        "UNKNOWN_REFERENCE",
        "DUPLICATE_ID",
        "BAD_FILE",
      ]),
    );
    for (const secret of [
      "Duchess",
      "Umbra",
      "duchess",
      "BLUE_SENTINEL",
      "GM_SENTINEL",
      "password",
      "secret-road",
      "traitor",
    ])
      expect(messages, secret).not.toContain(secret);
    expect(messages).toMatch(/prose \(line 10\)/); // the prose line holding the name and the secret
  });
  it("flags a file changed or deleted after Bardo wrote it", () => {
    const event: EventLine = {
      v: 1,
      seq: 1,
      id: "ev-1",
      ts: "",
      minute: 0,
      command: "add",
      summary: "",
      data: {},
      files: [
        { path: "characters/wren.md", before: null, after: sha256Hex(wren) },
        { path: "places/inn.md", before: null, after: sha256Hex(inn) },
      ],
      rolls: [],
      undoes: null,
      undoable: true,
    };
    const events = parseLog(
      JSON.stringify(event),
      (l) => JSON.parse(l) as EventLine,
    );
    const r = checkCampaign({
      configText: config,
      files: [file("characters/wren.md", `${wren}edited\n`)],
      events,
      dice: noLogs.dice,
    });
    expect(r.handEdits.map((h) => [h.path, h.hash === null])).toEqual([
      ["characters/wren.md", false],
      ["places/inn.md", true],
    ]);
  });
  it("says nothing of what the log says a refused folder holds (#119)", () => {
    const event: EventLine = {
      v: 1,
      seq: 1,
      id: "ev-1",
      ts: "",
      minute: 0,
      command: "add",
      summary: "",
      data: {},
      files: [
        { path: "characters/wren.md", before: null, after: sha256Hex(wren) },
        { path: "places/inn.md", before: null, after: sha256Hex(inn) },
      ],
      rolls: [],
      undoes: null,
      undoable: true,
    };
    const events = parseLog(
      JSON.stringify(event),
      (l) => JSON.parse(l) as EventLine,
    );
    const input = {
      configText: config,
      files: [file("characters/wren.md", wren)],
      events,
      dice: noLogs.dice,
    };
    // wren is at the inn, whose folder could not be read: neither unknown nor deleted
    expect(codes(checkCampaign(input), "errors")).toContain(
      "UNKNOWN_REFERENCE",
    );
    const r = checkCampaign({ ...input, refused: ["places/"] });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.handEdits).toEqual([]);
  });
  it("with an empty log, an id that may be in a refused folder is no unknown reference; one that cannot be still is (#125)", () => {
    const hollis =
      '---\nbardo: npc\nid: hollis\nname: "Hollis"\nat: inn\n---\n';
    const lost = '---\nbardo: npc\nid: lost\nname: "Lost"\nat: nowhere\n---\n';
    const knows = "<!-- bardo:knowledge v1 holder:ghost -->\n";
    const run = (refused: string[], files: ReturnType<typeof file>[]) =>
      checkCampaign({ configText: config, files, ...noLogs, refused });
    const all = [
      file("characters/wren.md", wren),
      file("places/inn.md", inn),
      file("npcs/hollis.md", hollis),
      file("npcs/lost.md", lost),
      file("knowledge/ghost.md", knows),
    ];
    const without = (folder: string) =>
      all.filter((f) => !f.path.startsWith(`${folder}/`));
    const found = (r: ReturnType<typeof checkCampaign>) =>
      [...r.errors, ...r.warnings].map((i) => [i.code, i.path]).sort();
    // as read: lost's at: names nothing, the inn's exit leads nowhere, ghost holds no one
    expect(found(run([], all))).toEqual([
      ["DANGLING_EXIT", "places/inn.md"],
      ["UNKNOWN_HOLDER", "knowledge/ghost.md"],
      ["UNKNOWN_REFERENCE", "npcs/lost.md"],
    ]);
    // characters/ refused: wren may be there (no BAD_PARTY), ghost may be one; lost stands at
    // no place, and places/ was read
    expect(found(run(["characters/"], without("characters")))).toEqual([
      ["DANGLING_EXIT", "places/inn.md"],
      ["UNKNOWN_REFERENCE", "npcs/lost.md"],
    ]);
    // places/ refused: every at: and exit may lead there; ghost is still no one's
    expect(found(run(["places/"], without("places")))).toEqual([
      ["UNKNOWN_HOLDER", "knowledge/ghost.md"],
    ]);
    // npcs/ refused: ghost may be an NPC
    expect(found(run(["npcs/"], without("npcs")))).toEqual([
      ["DANGLING_EXIT", "places/inn.md"],
    ]);
    // things/ refused: no person and no place may be there
    expect(found(run(["things/"], all))).toEqual(found(run([], all)));
  });
  it("a clue's finder or place that cannot be of a refused folder's kind is still unknown (#125)", () => {
    const clue = {
      id: "cl1",
      text: "A rope",
      gm: false,
      points: null,
      at: "nowhere",
      made: 1,
      found: [{ who: "ghost-finder", at: 1 }],
    };
    const unknown = (folders: ("thing" | "npc" | "place" | "faction")[]) =>
      storyIssues({
        threads: [],
        clues: [clue],
        quests: [],
        entities: new Map(),
        unread: { ids: new Map(), folders: new Set(folders) },
        eventsSince: () => 0,
        engine: defaultEngine,
        calendar: null,
      }).map((i) => i.message);
    const lies = "Clue cl1 lies at nowhere, which does not exist.";
    const found = "Clue cl1 was found by ghost-finder, who does not exist.";
    // things/ refused: a clue may lie on a thing there, but no thing finds one
    expect(unknown(["thing"])).toEqual([found]);
    // npcs/ refused: either may be an NPC
    expect(unknown(["npc"])).toEqual([]);
    // places/ refused: it may lie at a place there; a place finds nothing
    expect(unknown(["place"])).toEqual([found]);
    // factions/ refused: a clue may lie at a faction there; a faction finds nothing
    expect(unknown(["faction"])).toEqual([found]);
    expect(unknown([])).toEqual([lies, found]);
  });
  it("names a refused table, story file, entity or knowledge file to the party by its kind alone (#119)", () => {
    const issue = (path: string) => ({
      code: "BAD_FILE",
      message: `${path} leads outside the campaign through a symbolic link.`,
      path,
    });
    for (const [path, kind] of [
      ["tables/abbess-plot.md", "a table"],
      ["story/threads/th1.md", "a story file"],
      ["story/clues/cl2.md", "a story file"],
      ["npcs/sister-ide.md", "an entity file"],
      ["factions/black-hand.md", "an entity file"],
      ["knowledge/sister-ide.md", "a knowledge file"],
    ] as const) {
      const shown = refusedShown(issue(path));
      expect(shown.path).toBe(kind);
      // nothing of the file, nor whether it is GM-only, which only the file says
      expect(JSON.stringify(shown)).not.toMatch(
        /abbess|th1|cl2|sister|black|GM-only|\//,
      );
    }
    // the reason and hint come along, unless they too name the file
    expect(refusedShown(issue("tables/omens.md")).message).toBe(
      "A table's file leads outside the campaign through a symbolic link. bardo check --gm names it.",
    );
    expect(
      refusedShown({
        code: "BAD_FILE",
        message: "tables/omens.md is odd: Omens must go.",
        path: "tables/omens.md",
      }).message,
    ).toBe(
      "A table's file cannot be read: bardo check --gm names it and says why.",
    );
    // a folder's refusal names only Bardo's own folder; a file of no such kind is named
    for (const i of [
      issue("story/sessions/1.md"),
      { code: "BAD_FILE", message: "tables/ leads outside the campaign." },
    ])
      expect(refusedShown(i)).toEqual(i);
  });
  it("tracks game-state files only", () => {
    for (const p of [
      "bardo.json",
      "npcs/a.md",
      "factions/a.md",
      "knowledge/a.md",
      "sessions/2026-01-01.md",
      "rules/world/cal.md",
    ])
      expect(isTrackedPath(p)).toBe(true);
    for (const p of [
      "AGENTS.md",
      "README.md",
      ".bardo/state.json",
      "npcs/sub/a.md",
    ])
      expect(isTrackedPath(p)).toBe(false);
  });
  it("tracks a file directly in every tracked folder", () => {
    for (const folder of TRACKED_FOLDERS)
      expect(isTrackedPath(`${folder}/x.md`), folder).toBe(true);
  });
  // Review item 6: an event's rolls and the dice log must agree.
  it("reports a roll event with no dice record, and a dice record with no event", () => {
    const ev = (seq: number, rolls: string[]): EventLine => ({
      v: 1,
      seq,
      id: `ev-${seq}`,
      ts: "",
      minute: 0,
      command: "roll",
      summary: "",
      data: {},
      files: [],
      rolls,
      undoes: null,
      undoable: true,
    });
    const roll = (id: string, seq: number): DiceLine => ({
      v: 1,
      type: "roll",
      id,
      seq,
      ts: "",
      minute: 0,
      expr: "1d6",
      who: null,
      reason: "x",
      check: null,
      terms: [],
      total: 3,
    });
    const log = <T>(items: T[]) =>
      parseLog<T>(
        items.map((i) => JSON.stringify(i)).join("\n"),
        (l) => JSON.parse(l) as T,
      );
    const damaged = {
      configText: config.replace('["wren"]', "[]"),
      files: [],
      events: log([ev(1, ["r-1"]), ev(2, ["r-2"])]),
      dice: log([roll("r-1", 1), roll("r-3", 3)]),
    };
    const gm = checkCampaign({ ...damaged, gm: true });
    expect(
      gm.errors.map((e) => [e.code, e.message.match(/r-\d/)?.[0]]),
    ).toEqual([
      ["ROLL_NOT_LOGGED", "r-2"],
      ["ROLL_WITHOUT_EVENT", "r-3"],
    ]);
    // a player's report names neither the roll nor the event: both count the campaign's rolls (#96)
    const party = checkCampaign(damaged);
    expect(party.errors.map((e) => e.code)).toEqual([
      "ROLL_NOT_LOGGED",
      "ROLL_WITHOUT_EVENT",
    ]);
    for (const e of party.errors) expect(e.message).not.toMatch(/\d/);
  });
  // #96: a player's report counts and names only the rolls the party's sight log shows, its
  // line's, those it weighs for re-rolls (a line it does not see) and its own
  it("a player's report counts and warns of the rolls its sight log shows, and no others", () => {
    const ev = (seq: number, rolls: string[]): EventLine => ({
      v: 1,
      seq,
      id: `ev-${seq}`,
      ts: "",
      minute: 0,
      command: "roll",
      summary: "",
      data: {},
      files: [],
      rolls,
      undoes: null,
      undoable: true,
    });
    const roll = (id: string, seq: number): DiceLine => ({
      v: 1,
      type: "roll",
      id,
      seq,
      ts: "",
      minute: 0,
      expr: "1d6",
      who: null,
      reason: null,
      check: null,
      terms: [],
      total: 3,
    });
    const log = <T>(items: T[]) =>
      parseLog<T>(
        items.map((i) => JSON.stringify(i)).join("\n"),
        (l) => JSON.parse(l) as T,
      );
    const seenEvent = (
      seq: number,
      sight: Partial<SeenEvent["sight"]>,
    ): SeenEvent => ({
      seq,
      id: `ev-${seq}`,
      ts: "",
      minute: 0,
      sight: { command: "roll", line: null, names: [], rolls: [], ...sight },
    });
    const report = (seen: readonly SeenEvent[]) =>
      checkCampaign({
        configText: config.replace('["wren"]', "[]"),
        files: [],
        events: log([1, 2, 3, 4].map((n) => ev(n, [`r-${n}`]))),
        dice: log([1, 2, 3, 4].map((n) => roll(`r-${n}`, n))),
        seen: { log: seen, read: (t) => t },
      });
    const named = (r: ReturnType<typeof report>) =>
      r.warnings
        .filter((w) => w.code === "ROLL_WITHOUT_REASON")
        .map((w) => w.message.match(/r-\d/)?.[0]);
    // r-1 by its line, r-2 by a key with no line, r-3 as the viewer's own; r-4 never seen
    const r = report([
      seenEvent(1, { line: "rolls", rolls: ["r-1"] }),
      seenEvent(2, { keys: [{ id: "r-2", key: "k" }] }),
      seenEvent(3, {
        dice: [
          {
            id: "r-3",
            who: "wren",
            expr: "1d6",
            total: 3,
            band: null,
            reason: null,
            check: null,
          },
        ],
      }),
    ]);
    expect(r.counts.rolls).toBe(3);
    expect(named(r)).toEqual(["r-1", "r-2", "r-3"]);
    // with nothing seen, nothing counts or is named
    const none = report([]);
    expect(none.counts.rolls).toBe(0);
    expect(named(none)).toEqual([]);
  });
});
