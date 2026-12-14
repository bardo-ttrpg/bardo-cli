// The twin tests (noninterference/play.ts) compare every player view between two games that differ
// only in what is hidden. Their list of views is kept by hand, so this derives the read commands
// from GM_FLAGS (src/templates/gmFlags.ts, which gm-flags.test.ts checks against the command tree)
// and fails when one has no view in the list (#197).
import { describe, expect, it } from "vitest";
import { GM_FLAGS as FLAGS } from "../src/templates/gmFlags.ts";
import { walked } from "./command-tree.ts";
import { M13_VIEWS, VIEWS } from "./noninterference/play.ts";

/** Commands with no --gm that only read or show: each needs a twin view. */
const READS_WITHOUT_GM = [
  "rules",
  "rules list",
  "time",
  "setup",
  "module",
  "guide",
  "limits",
  "item",
  "player",
  "spotlight",
  "world pack",
  "fight settings",
];

/** Commands with no --gm that change something, or only group changes: no view to compare. */
const CHANGES_WITHOUT_GM = [
  "",
  "init",
  "play",
  "setup answer",
  "setup ask",
  "setup done",
  "session start",
  "session end",
  "module on",
  "module off",
  "quest add",
  "quest step",
  "quest deadline",
  "quest close",
  "thread close",
  "thread reopen",
  "clue found",
  "rules add",
  "rules approve",
  "rules put",
  "world seed",
  "world pack use",
  "world routine",
  "world npc",
  "limits add",
  "limits remove",
  "pause",
  "resume",
  "puzzle hint",
  "hide",
  "create",
  "player add",
  "player remove",
  "handout",
];

/** Read commands that no twin view runs, with the reason. */
const EXEMPT: Record<string, string> = {};

const views = [...VIEWS({ thread: "t", clue: "c", gmClue: "g" }), ...M13_VIEWS];
const paths = Object.keys(FLAGS);
const wordsOf = (path: string) => (path === "" ? [] : path.split(" "));
/** The command a view runs: the longest command path its words begin with. */
const commandOf = (view: readonly string[]) =>
  paths
    .filter((p) => wordsOf(p).every((w, i) => view[i] === w))
    .sort((x, y) => wordsOf(y).length - wordsOf(x).length)[0];
const viewed = new Set(views.map(commandOf));
const covered = (path: string) => viewed.has(path);

const reads = Object.entries(FLAGS)
  .filter(([path, f]) =>
    f.gm === null ? READS_WITHOUT_GM.includes(path) : f.gm === "view",
  )
  .map(([path]) => path);

describe("every read command is a twin view", () => {
  it("classifies every command that has no --gm as a read or a change", () => {
    const noGm = Object.entries(FLAGS)
      .filter(([, f]) => f.gm === null && !f.reply)
      .map(([path]) => path);
    expect(
      noGm.filter(
        (p) => !READS_WITHOUT_GM.includes(p) && !CHANGES_WITHOUT_GM.includes(p),
      ),
      "a command with no --gm: add it to READS_WITHOUT_GM (it shows something) or CHANGES_WITHOUT_GM in packages/cli/test/view-coverage.test.ts",
    ).toEqual([]);
    expect(
      [...READS_WITHOUT_GM, ...CHANGES_WITHOUT_GM].filter(
        (p) => !noGm.includes(p),
      ),
      "an entry that is no command with no --gm",
    ).toEqual([]);
  });

  it("has a view in the twin list, or a reason, for each", () => {
    expect(reads.length).toBeGreaterThan(30);
    expect(
      reads.filter((p) => !covered(p) && !(p in EXEMPT)),
      "add the command to VIEWS in packages/cli/test/noninterference/play.ts, or to EXEMPT here with the reason",
    ).toEqual([]);
    expect(
      Object.keys(EXEMPT).filter((p) => !reads.includes(p) || covered(p)),
      "an EXEMPT entry that no longer needs it",
    ).toEqual([]);
  });

  it("the command table is the real command tree", () => {
    expect([...walked().keys()].sort()).toEqual(paths.sort());
  });

  it("the cover check is not vacuous", () => {
    expect(covered("table show")).toBe(true);
    expect(commandOf(["quest", "list"])).toBe("quest list");
    expect(covered("no such command")).toBe(false);
  });
});
