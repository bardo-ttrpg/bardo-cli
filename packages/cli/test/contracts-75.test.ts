// Issue #75: BARDO_CAMPAIGN beat the folder you stand in, so a stale one wrote to another
// campaign; a --campaign folder that is missing or a file got the hint for no campaign at all;
// out-of-range dice read as "not understood"; and history -n 0 showed one entry. check --json
// had three shapes, ok not mirroring the exit code; init --here after a stopped init reported
// its success as CAMPAIGN_EXISTS, and parallel inits told the losers it had stopped; refusals
// named the wrong cause; and smaller things (see each test).
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  bardoBin,
  bardoBinAsync,
  bardoIn,
  cleanup,
  copyExample,
  ENTRY,
  type Ran,
  spawnBounded,
  tempDir,
} from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});
const campaign = () => {
  const dir = copyExample();
  made.push(dir);
  return dir;
};
const inFolder = (
  cwd: string,
  env: Record<string, string>,
  ...args: string[]
) =>
  spawnBounded(process.execPath, [ENTRY, ...args], {
    cwd,
    env: { ...process.env, ...env },
  });

describe("CLI contracts (issue #75)", () => {
  it("the folder you stand in wins over BARDO_CAMPAIGN, which is used outside any campaign", () => {
    const here = campaign();
    const other = campaign();
    const r = inFolder(here, { BARDO_CAMPAIGN: other }, "record", "Here.");
    expect(r.status, r.stderr).toBe(0);
    const log = (dir: string) =>
      readFileSync(join(dir, ".bardo/events.jsonl"), "utf8");
    expect(log(here)).toContain("Here.");
    expect(() => log(other)).toThrow();
    const outside = inFolder(
      join(here, ".."),
      { BARDO_CAMPAIGN: other },
      "record",
      "There.",
    );
    expect(outside.status, outside.stderr).toBe(0);
    expect(log(other)).toContain("There.");
  });
  it("a --campaign folder that is missing or a file is named as such, with a hint that fits", async () => {
    const dir = campaign();
    const missing = await bardoIn(join(dir, "nope"), "scene", "--json");
    expect(missing.json).toMatchObject({
      error: {
        code: "NO_CAMPAIGN",
        message: expect.stringContaining("does not exist"),
      },
    });
    const file = join(dir, "..", "a-file");
    writeFileSync(file, "x");
    const isFile = await bardoIn(file, "scene", "--json");
    expect(isFile.json).toMatchObject({
      error: { message: expect.stringContaining("is a file") },
    });
    // the path typed is never shown: it could hold a hidden name, and no lens exists yet
    expect(JSON.stringify(missing.json)).not.toContain("nope");
    expect(JSON.stringify(isFile.json)).not.toContain("a-file");
    for (const r of [missing, isFile])
      expect(JSON.stringify(r.json)).not.toMatch(
        /parent folder|pass --campaign/,
      );
  });
  it("dice past a limit name the limit, never 'not understood'", async () => {
    const dir = campaign();
    for (const [expr, says] of [
      ["1000d6", /dice per term/],
      ["2d6+99999999", /at most 1,000/],
      ["1d99999", /sides/],
      // any length, up to the expression's 64 characters (PR #88 review)
      ["2d6+0000001001", /at most 1,000/],
      ["1d000000001001", /sides/],
    ] as const) {
      const r = await bardoIn(dir, "roll", expr, "--reason", "x", "--json");
      expect(r.json).toMatchObject({ error: { code: "BAD_DICE" } });
      expect(JSON.stringify(r.json), expr).toMatch(says);
    }
  });
  it("history refuses a count of 0 or less", async () => {
    const dir = campaign();
    for (const n of ["0", "-5"]) {
      const r = await bardoIn(dir, "history", "-n", n, "--json");
      expect(r.json, n).toMatchObject({ ok: false, error: { code: "USAGE" } });
    }
  });
});

const SALT_ROAD = fileURLToPath(
  new URL("../../../examples/the-salt-road", import.meta.url),
);
const saltRoad = () => {
  const dir = join(tempDir(), "campaign");
  cpSync(SALT_ROAD, dir, { recursive: true });
  made.push(dir);
  return dir;
};
const TESTING = { BARDO_TESTING: "1" };
const initIn = (dir: string, env: Record<string, string>, ...args: string[]) =>
  spawnBounded(process.execPath, [ENTRY, "init", dir, ...args, "--json"], {
    env: { ...process.env, ...TESTING, ...env },
  });
const jsonOf = (stdout: string) =>
  JSON.parse(stdout.trim().split("\n").pop() ?? "");

/** Moves `rel` (a file or folder) of the campaign `dir` to `out` and links it back from there. */
const linkOut = (dir: string, out: string, rel: string) => {
  const away = join(out, rel.replaceAll("/", "-"));
  renameSync(join(dir, rel), away);
  symlinkSync(away, join(dir, rel));
};

/** A --json result's data, as check, thread add and the like give it. */
const dataOf = (r: Ran) =>
  (r.json?.data ?? {}) as {
    errors?: { code: string; message: string; path?: string }[];
    warnings?: unknown[];
    threadId?: string;
  };

describe("check --json has one shape, and ok mirrors the exit code (issue #75)", () => {
  const SUCCESS = ["command", "data", "ok", "revision", "warnings"];
  const sound = (r: Ran) => {
    expect(r.json, r.stdout).not.toBeNull();
    const json = r.json as unknown as Record<string, unknown> & {
      data: { errors: { code: string }[] };
    };
    expect(r.code, r.stdout).toBe(json.ok ? 0 : 2);
    expect(Object.keys(json).sort()).toEqual(
      json.ok ? SUCCESS : [...SUCCESS, "error"].sort(),
    );
    expect(json.command).toBe("check");
    expect(json.ok).toBe(json.data.errors.length === 0);
    return json as typeof json & { error?: { code: string } };
  };
  const errorCodes = (json: { data: { errors: { code: string }[] } }) =>
    json.data.errors.map((e) => e.code);
  const broken = () => {
    const dir = campaign();
    writeFileSync(
      join(dir, "npcs/stray.md"),
      '---\nbardo: npc\nid: stray\nname: "Stray"\nat: nowhere-at-all\n---\n',
    );
    return dir;
  };

  it("a sound campaign: ok, exit 0", async () => {
    const json = sound(await bardoIn(campaign(), "check", "--json"));
    expect(json.ok).toBe(true);
  });
  it("errors: ok false with CHECK_FAILED and the report, exit 2, in every mode", async () => {
    for (const mode of [[], ["--gm"], ["--accept"], ["--fix"]]) {
      const json = sound(await bardoIn(broken(), "check", ...mode, "--json"));
      expect(json.error?.code, mode.join(" ")).toBe("CHECK_FAILED");
      expect(errorCodes(json), mode.join(" ")).toContain(
        mode.includes("--gm") ? "UNKNOWN_REFERENCE" : "ENTITY_FILE_ISSUE",
      );
    }
    const text = await bardoIn(broken(), "check", "--gm");
    expect(text.code).toBe(2);
    expect(text.stdout).toContain("UNKNOWN_REFERENCE");
  });
  it("a pending journal: the same shape, exit 2", async () => {
    const dir = campaign();
    const crashed = bardoBin(dir, ["record", "Stopped."], {
      ...TESTING,
      BARDO_TEST_FAULT: "journal",
    });
    expect(crashed.code).toBe(86);
    const json = sound(await bardoIn(dir, "check", "--json"));
    expect(json.error?.code).toBe("PENDING_RECOVERY");
    expect(errorCodes(json)).toEqual(["PENDING_RECOVERY"]);
  });
  it("a file linked out of the campaign is one of the errors, exit 2, never exit 4 with no report", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    writeFileSync(
      join(out, "outsider.md"),
      '---\nbardo: npc\nid: outsider\nname: "Outsider"\nat: lantern-inn\n---\n\nOUTSIDE-PRIVATE\n',
    );
    const dir = campaign();
    symlinkSync(join(out, "outsider.md"), join(dir, "npcs/outsider.md"));
    for (const mode of [[], ["--gm"]]) {
      const r = await bardoIn(dir, "check", ...mode, "--json");
      const json = sound(r);
      expect(json.error?.code).toBe("CHECK_FAILED");
      expect(errorCodes(json)).toContain("BAD_FILE");
      expect(r.stdout).not.toContain("OUTSIDE-PRIVATE");
      // the refusal's hint comes along, as a command's own refusal gives it (PR #107 review)
      expect(JSON.stringify(json.data.errors)).toContain(
        "Replace the link with a real file or folder.",
      );
    }
    const own = campaign();
    expect((await bardoIn(own, "record", "One.")).code).toBe(0);
    writeFileSync(
      join(out, "state.json"),
      readFileSync(join(own, ".bardo/state.json")),
    );
    cleanup(join(own, ".bardo/state.json"));
    symlinkSync(join(out, "state.json"), join(own, ".bardo/state.json"));
    // --accept and --fix give the same report (PR #107 review)
    for (const mode of [[], ["--gm"], ["--accept"], ["--fix"]]) {
      const json = sound(await bardoIn(own, "check", ...mode, "--json"));
      expect(json.error?.code, mode.join(" ")).toBe("CHECK_FAILED");
      expect(errorCodes(json)).toContain("BAD_FILE");
      // the revision the log holds, not 0 (PR #107 review)
      expect(json.revision).toBe(1);
    }
  });
  it("check --gm reports a linked entity file once: no UNKNOWN_HOLDER or deleted HAND_EDIT beside its BAD_FILE (#113)", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    const dir = campaign();
    // an NPC Bardo wrote (add) and what it knows (learn): a tracked NPC file and a knowledge
    // file for it, so check has both to report on
    await bardoIn(dir, "add", "npc", "Wraith", "--id", "wraith");
    await bardoIn(dir, "learn", "wraith", "The wraith knows the ford.");
    // the NPC file's content copied outside, the file deleted and linked back to the copy
    writeFileSync(
      join(out, "wraith.md"),
      readFileSync(join(dir, "npcs/wraith.md"), "utf8"),
    );
    unlinkSync(join(dir, "npcs/wraith.md"));
    symlinkSync(join(out, "wraith.md"), join(dir, "npcs/wraith.md"));
    const r = await bardoIn(dir, "check", "--gm", "--json");
    const json = sound(r);
    expect(r.code, r.stdout).toBe(2);
    expect(json.error?.code).toBe("CHECK_FAILED");
    const data = json.data as unknown as {
      errors: { code: string; message: string }[];
      warnings: { code: string; message: string }[];
    };
    const bad = data.errors.filter((e) => e.message.includes("npcs/wraith.md"));
    expect(bad.length).toBe(1);
    expect(bad[0]?.code).toBe("BAD_FILE");
    expect(data.errors.some((e) => e.code === "UNKNOWN_HOLDER")).toBe(false);
    expect(data.warnings.some((e) => e.code === "UNKNOWN_HOLDER")).toBe(false);
    expect(
      data.warnings.some((e) => e.message.includes("deleted outside Bardo")),
    ).toBe(false);
  });
  it("a linked file with a hidden name in its path: the party's check names no entity file, the GM's names it (#113, #119)", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    const dir = campaign();
    const text =
      '---\nbardo: npc\nid: quillon\nname: "Quillon"\nshown_as: "a veiled nun"\nat: lantern-inn\n---\n';
    writeFileSync(join(dir, "npcs/quillon.md"), text);
    expect((await bardoIn(dir, "check", "--accept")).code).toBe(0);
    writeFileSync(join(out, "quillon.md"), text);
    unlinkSync(join(dir, "npcs/quillon.md"));
    symlinkSync(join(out, "quillon.md"), join(dir, "npcs/quillon.md"));
    const party = await bardoIn(dir, "check", "--json");
    expect(party.code, party.stdout).toBe(2);
    expect(party.stdout + party.stderr).not.toMatch(/quillon|npcs\//i);
    // the lens cannot read the file, so its path is never shown, hidden or not (#119)
    expect(dataOf(party).errors?.map((e) => e.path)).toEqual([
      "an entity file",
    ]);
    const text2 = await bardoIn(dir, "check");
    expect(text2.stdout + text2.stderr).not.toMatch(/quillon|npcs\//i);
    const gm = await bardoIn(dir, "check", "--gm", "--json");
    expect(gm.code, gm.stdout).toBe(2);
    const gmJson = gm.json as unknown as {
      warnings: { code: string }[];
      data: { errors: { code: string; path?: string }[] };
    };
    expect(gmJson.warnings.map((w) => w.code)).not.toContain("PATHS_HIDDEN");
    const bad = gmJson.data.errors.filter(
      (e) => e.code === "BAD_FILE" && e.path === "npcs/quillon.md",
    );
    expect(bad.length).toBe(1);
    const gmText = await bardoIn(dir, "check", "--gm");
    expect(gmText.stdout).toContain("npcs/quillon.md leads outside");
  });
  it("the party's check names a linked table or thread by its kind alone, GM-only or not; the GM's names both (#119)", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    const dir = campaign();
    const table = await bardoIn(
      dir,
      ...["table", "add", "abbess-betrayal", "--gm", "--name", "Abbess plot"],
      ...["--entry", "poison", "--entry", "knife"],
    );
    expect(table.code, table.stdout).toBe(0);
    const thread = await bardoIn(
      dir,
      ...["thread", "add", "The abbess plots", "--gm", "--json"],
    );
    expect(thread.code, thread.stdout).toBe(0);
    const id = String(dataOf(thread).threadId);
    expect(id).toMatch(/^th[0-9a-f]{12}$/);
    const linked = ["tables/abbess-betrayal.md", `story/threads/${id}.md`];
    for (const rel of linked) linkOut(dir, out, rel);
    const party = await bardoIn(dir, "check", "--json");
    expect(party.code, party.stdout).toBe(2);
    const text = await bardoIn(dir, "check");
    expect(text.code, text.stdout).toBe(2);
    for (const shown of [party.stdout, text.stdout + text.stderr]) {
      expect(shown).not.toMatch(/abbess|tables\/|story\/threads/i);
      expect(shown).not.toMatch(new RegExp(`\\b${id}\\b`));
      // whether it is GM-only is in the file: nothing says it is, or is not
      expect(shown).not.toMatch(/GM-only/);
    }
    expect(
      dataOf(party)
        .errors?.map((e) => e.path)
        .sort(),
    ).toEqual(["a story file", "a table"]);
    const gm = await bardoIn(dir, "check", "--gm", "--json");
    expect(
      dataOf(gm)
        .errors?.map((e) => e.path)
        .sort(),
    ).toEqual(linked.sort());
  });
  it("check --gm reports a linked folder once: nothing of the files the log says it holds (#119)", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    const base = campaign();
    // an NPC and what it knows, the oracle's twist tables, a thread and a clue pointing to it,
    // and the combat rule: each folder holds something another file or the config names
    for (const args of [
      ["add", "npc", "Wraith", "--id", "wraith"],
      ["learn", "wraith", "The wraith knows the ford."],
      ["module", "on", "oracle"],
    ])
      expect((await bardoIn(base, ...args)).code, args.join(" ")).toBe(0);
    const thread = await bardoIn(base, "thread", "add", "Who rang?", "--json");
    const th = String(dataOf(thread).threadId);
    const clue = await bardoIn(
      base,
      "clue",
      "add",
      "A rope",
      "--points-to",
      th,
    );
    expect(clue.code, clue.stdout).toBe(0);
    const sound = await bardoIn(base, "check", "--gm", "--json");
    expect(sound.json?.ok, sound.stdout).toBe(true);
    expect(sound.json?.data).toMatchObject({ warnings: [] });
    for (const folder of [
      "npcs",
      "rules",
      "story",
      "story/threads",
      "tables",
    ]) {
      const dir = join(tempDir(), "campaign");
      made.push(dir);
      cpSync(base, dir, { recursive: true });
      linkOut(dir, out, folder);
      const r = await bardoIn(dir, "check", "--gm", "--json");
      expect(r.code, r.stdout).toBe(2);
      expect(dataOf(r).warnings, folder).toEqual([]);
      // one BAD_FILE, the linked folder's: not one more for each folder inside it
      expect(
        dataOf(r).errors?.map((e) => [e.code, e.message.split(" ")[0]]),
        folder,
      ).toEqual([["BAD_FILE", `${folder}/`]]);
    }
  });
  it("check --gm asks for no main quest when the session-zero file is linked out: whether it is done is in that file (#119)", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    const dir = join(tempDir(), "campaign");
    made.push(dir);
    expect(initIn(dir, {}, "--name", "Linked").status).toBe(0);
    const rel = "story/session-zero.md";
    renameSync(join(dir, rel), join(out, "session-zero.md"));
    symlinkSync(join(out, "session-zero.md"), join(dir, rel));
    const r = await bardoIn(dir, "check", "--gm", "--json");
    expect(r.code, r.stdout).toBe(2);
    expect(dataOf(r).warnings).toEqual([]);
    expect(dataOf(r).errors?.map((e) => e.path)).toEqual([rel]);
  });
  it("check --gm with the quests linked out says nothing of them, and keeps every other warning (#119)", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    const dir = campaign();
    for (const args of [
      ["limits", "add", "line", "spiders"],
      ["thread", "add", "Who keeps the spiders in the mill?"],
      ["module", "on", "exploration"],
      ["add", "place", "Hidden Crypt", "--id", "crypt"],
      ["hide", "crypt"],
      ["module", "off", "exploration"],
    ])
      expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);
    linkOut(dir, out, "story/quests.md");
    const r = await bardoIn(dir, "check", "--gm", "--json");
    expect(r.code, r.stdout).toBe(2);
    expect(dataOf(r).errors?.map((e) => [e.code, e.path])).toEqual([
      ["BAD_FILE", "story/quests.md"],
    ]);
    // no NO_MAIN_QUEST: the main quest may be in the file
    expect(
      (dataOf(r).warnings as { code: string }[]).map((w) => w.code).sort(),
    ).toEqual(["LINE_CROSSED", "SECRET_PLACE_OFF"]);
  });
  it("check --gm says nothing of what names a linked thread or table, and the rest as before (#119)", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    const dir = campaign();
    const thread = await bardoIn(dir, "thread", "add", "Who rang?", "--json");
    const th = String(dataOf(thread).threadId);
    const clue = async (text: string) => {
      const r = await bardoIn(dir, "clue", "add", text, "--points-to", th);
      expect(r.code, r.stdout).toBe(0);
      return r;
    };
    await clue("A rope");
    await clue("A knot");
    for (const [id, entry] of [
      ["inner", "a"],
      ["outer", "{table:inner}"],
    ] as const) {
      const args = ["table", "add", id, "--name", id, "--entry", entry];
      expect(
        (await bardoIn(dir, ...args, "--entry", "plain")).code,
        args.join(" "),
      ).toBe(0);
    }
    // the second clue, by hand, points to a thread there is none of
    const clues = readdirSync(join(dir, "story/clues")).sort();
    const knot = join(dir, "story/clues", clues.at(-1) ?? "");
    writeFileSync(
      knot,
      readFileSync(knot, "utf8").replace(`points:${th} `, "points:th99 "),
    );
    for (const rel of [`story/threads/${th}.md`, "tables/inner.md"])
      linkOut(dir, out, rel);
    const r = await bardoIn(dir, "check", "--gm", "--json");
    expect(r.code, r.stdout).toBe(2);
    expect(
      dataOf(r)
        .errors?.map((e) => [e.code, e.path])
        .sort(),
    ).toEqual([
      ["BAD_FILE", `story/threads/${th}.md`],
      ["BAD_FILE", "tables/inner.md"],
    ]);
    const warnings = dataOf(r).warnings as { code: string; path?: string }[];
    expect(warnings.map((w) => [w.code, w.path]).sort()).toEqual([
      ["HAND_EDIT", `story/clues/${clues.at(-1)}`],
      ["UNKNOWN_REFERENCE", `story/clues/${clues.at(-1)}`],
    ]);
  });
  it("the party's check names no linked entity file: a GM-only faction, a hidden name no event recorded (#119)", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    const dir = campaign();
    for (const args of [
      ["module", "on", "factions"],
      ["add", "faction", "Black Hand", "--gm"],
    ])
      expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);
    linkOut(dir, out, "factions/black-hand.md");
    // made by hand and linked in, never accepted: only the file knows the name it hides
    writeFileSync(
      join(out, "sister-ide.md"),
      '---\nbardo: npc\nid: sister-ide\nname: "Sister Ide"\nshown_as: "a grey nun"\nat: lantern-inn\n---\n',
    );
    symlinkSync(join(out, "sister-ide.md"), join(dir, "npcs/sister-ide.md"));
    const party = await bardoIn(dir, "check", "--json");
    expect(party.code, party.stdout).toBe(2);
    const text = await bardoIn(dir, "check");
    for (const shown of [party.stdout, text.stdout + text.stderr])
      expect(shown).not.toMatch(/black|sister|\bide\b|factions\/|npcs\//i);
    // both fail alike: one line, so the party counts no unreadable files (#125 review)
    expect(dataOf(party).errors?.map((e) => e.path)).toEqual([
      "an entity file",
    ]);
    const gm = await bardoIn(dir, "check", "--gm", "--json");
    expect(
      dataOf(gm)
        .errors?.map((e) => e.path)
        .sort(),
    ).toEqual(["factions/black-hand.md", "npcs/sister-ide.md"]);
  });
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "a stopped command keeps its report when the state cannot be read for another reason",
    async () => {
      const dir = campaign();
      expect((await bardoIn(dir, "record", "One.")).code).toBe(0);
      expect(
        bardoBin(dir, ["record", "Stopped."], {
          ...TESTING,
          BARDO_TEST_FAULT: "journal",
        }).code,
      ).toBe(86);
      chmodSync(join(dir, ".bardo/state.json"), 0);
      try {
        const json = sound(await bardoIn(dir, "check", "--json"));
        expect(json.error?.code).toBe("PENDING_RECOVERY");
      } finally {
        chmodSync(join(dir, ".bardo/state.json"), 0o644);
      }
    },
  );
});

describe("init after a stopped init, and inits run together (issue #75)", () => {
  // check cannot run while another command holds the lock, so the hint is the lock's own (PR
  // #107 review)
  it("an init that waits out another command's lock says so, not to run check", () => {
    const root = tempDir();
    const dir = join(root, "c");
    mkdirSync(join(dir, ".bardo"), { recursive: true });
    writeFileSync(
      join(dir, ".bardo/lock"),
      JSON.stringify({
        pid: 1,
        host: "elsewhere.invalid",
        ts: Date.now(),
        token: "x",
      }),
    );
    try {
      for (const args of [[], ["--here"]]) {
        const r = initIn(dir, { BARDO_LOCK_WAIT_MS: "300" }, ...args);
        expect(jsonOf(r.stdout).error, args.join(" ")).toEqual({
          code: "LOCK_TIMEOUT",
          message: "Another bardo command holds the campaign lock. Try again.",
          hint: "Try again. Bardo never takes the lock from a running command; if none is running, remove .bardo/lock by hand.",
        });
      }
    } finally {
      cleanup(root);
    }
  });
  for (const fault of ["journal", "undo"])
    it(`after a stop at ${fault}, init --here finishes it and says so; without --here it is INIT_STOPPED`, () => {
      const dir = join(tempDir(), "campaign");
      made.push(dir);
      expect(
        initIn(dir, { BARDO_TEST_FAULT: fault }, "--name", "Kept").status,
      ).toBe(86);
      const plain = initIn(dir, {}, "--name", "Kept");
      expect(plain.status, plain.stdout).toBe(2);
      expect(jsonOf(plain.stdout)).toMatchObject({
        ok: false,
        error: { code: "INIT_STOPPED" },
      });
      const here = initIn(dir, {}, "--name", "Kept", "--here");
      expect(here.status, here.stdout).toBe(0);
      expect(jsonOf(here.stdout)).toMatchObject({
        ok: true,
        command: "init",
        data: { name: "Kept" },
      });
      expect(existsSync(join(dir, "bardo.json"))).toBe(true);
      const again = initIn(dir, {}, "--name", "Kept", "--here");
      expect(jsonOf(again.stdout)).toMatchObject({
        error: { code: "CAMPAIGN_EXISTS" },
      });
    });
  it("five inits on one folder: one makes it, the others find it made, never 'stopped part-way'", async () => {
    const dir = join(tempDir(), "campaign");
    made.push(dir);
    const runs = await Promise.all(
      Array.from({ length: 5 }, () =>
        bardoBinAsync(dir, ["init", "--name", "Five", "--json"], {
          ...TESTING,
          BARDO_LOCK_WAIT_MS: "60000",
        }),
      ),
    );
    const won = runs.filter((r) => r.json?.ok);
    expect(won, runs.map((r) => r.stdout).join("\n")).toHaveLength(1);
    for (const r of runs.filter((x) => !x.json?.ok)) {
      expect(r.json, r.stdout).toMatchObject({
        error: { code: "CAMPAIGN_EXISTS" },
      });
      expect(r.code).toBe(2);
    }
  });
});

describe("refusals name their real cause (issue #75)", () => {
  it("a tab or an HTML comment marker in one-line text is named as such", async () => {
    const dir = campaign();
    const tab = await bardoIn(dir, "record", "a\tb", "--json");
    expect(tab.json).toMatchObject({ error: { code: "BAD_TEXT" } });
    expect(JSON.stringify(tab.json)).toMatch(/tab/);
    const reason = await bardoIn(
      dir,
      "roll",
      "2d6",
      "--reason",
      "x <!-- y",
      "--json",
    );
    expect(JSON.stringify(reason.json)).toMatch(/HTML comment/);
    const root = tempDir();
    made.push(join(root, "x"));
    const named = initIn(join(root, "c"), {}, "--name", "a <!-- b");
    expect(jsonOf(named.stdout)).toMatchObject({ error: { code: "BAD_TEXT" } });
    expect(named.stdout).toMatch(/HTML comment/);
  });
  it("one bad value in a character file is reported once, as that file's own problem", async () => {
    const dir = saltRoad();
    const file = join(dir, "characters/pell.md");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace("  hp: 8", "  hp: banana"),
    );
    const r = await bardoIn(dir, "check", "--json", "--gm");
    const data = (
      r.json as unknown as {
        data: {
          errors: { code: string; path?: string }[];
          warnings: { code: string }[];
        };
      }
    ).data;
    expect(data.errors).toEqual([
      expect.objectContaining({ code: "BAD_FILE", path: "characters/pell.md" }),
    ]);
    expect(data.warnings.map((w) => w.code)).not.toContain("UNKNOWN_HOLDER");
  });
});

describe("smaller contracts (issue #75)", () => {
  it("check says a read finishes a stopped command too, and history does", async () => {
    const dir = campaign();
    expect(
      bardoBin(dir, ["record", "Stopped."], {
        ...TESTING,
        BARDO_TEST_FAULT: "journal",
      }).code,
    ).toBe(86);
    const c = await bardoIn(dir, "check", "--gm", "--json");
    const said = JSON.stringify(c.json);
    expect(said).not.toMatch(/changes the campaign/);
    expect(said).toMatch(/bardo history/);
    // check --gm leaves it too: only --accept and --fix finish it (PR #107 review)
    expect(said).toMatch(/without --accept or --fix/);
    expect((await bardoIn(dir, "history", "--json")).code).toBe(0);
    expect(existsSync(join(dir, ".bardo/pending.json"))).toBe(false);
    expect(readFileSync(join(dir, ".bardo/events.jsonl"), "utf8")).toContain(
      "Stopped.",
    );
  });
  it("init inside another campaign warns that it nests", () => {
    const dir = campaign();
    const inner = join(dir, "characters", "sub");
    const r = initIn(inner, {}, "--name", "Inner");
    expect(r.status, r.stdout).toBe(0);
    expect(jsonOf(r.stdout)).toMatchObject({
      ok: true,
      warnings: [expect.objectContaining({ code: "NESTED_CAMPAIGN" })],
    });
    const alone = join(tempDir(), "campaign");
    made.push(alone);
    expect(
      jsonOf(initIn(alone, {}, "--name", "Alone").stdout).warnings,
    ).toEqual([]);
  });
  it("undoing the first thread or clue leaves an empty folder that check passes over", async () => {
    const dir = campaign();
    for (const [cmd, folder] of [
      ["thread", "story/threads"],
      ["clue", "story/clues"],
    ] as const) {
      expect((await bardoIn(dir, cmd, "add", "A lead.")).code).toBe(0);
      expect((await bardoIn(dir, "undo")).code).toBe(0);
      expect(readdirSync(join(dir, folder))).toEqual([]);
    }
    const r = await bardoIn(dir, "check", "--json");
    expect(r.json).toMatchObject({
      ok: true,
      data: { errors: [], warnings: [] },
    });
    expect((await bardoIn(dir, "thread", "add", "Again.")).code).toBe(0);
  });
});

describe("review of PR #107", () => {
  it("an init that meets a linked hidden-name file names no file", () => {
    const dir = campaign();
    for (const f of ["bardo.json", "story/quests.md"]) cleanup(join(dir, f));
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    writeFileSync(
      join(out, "sister-ide.md"),
      '---\nbardo: npc\nid: sister-ide\nname: "Sister Ide"\nshown_as: "a veiled nun"\nat: lantern-inn\n---\n',
    );
    symlinkSync(join(out, "sister-ide.md"), join(dir, "npcs/sister-ide.md"));
    const r = initIn(dir, {}, "--here");
    expect(jsonOf(r.stdout)).toMatchObject({ ok: false });
    expect(r.stdout + r.stderr).not.toMatch(/sister/i);
  });
  it("a planted story/ folder is refused before init makes anything", () => {
    const root = tempDir();
    made.push(join(root, "x"));
    const dir = join(root, "c");
    mkdirSync(join(dir, "story"), { recursive: true });
    writeFileSync(join(dir, "story/session-zero.md"), "# Session zero\n");
    expect(jsonOf(initIn(dir, {}, "--here").stdout)).toMatchObject({
      error: { code: "CAMPAIGN_EXISTS" },
    });
    expect(readdirSync(dir)).toEqual(["story"]);
    cleanup(join(dir, "story"));
    expect(jsonOf(initIn(dir, {}).stdout)).toMatchObject({ ok: true });
  });
  it("init --here that finishes a stopped nested init still warns that it nests", () => {
    const inner = join(campaign(), "characters", "sub");
    expect(
      initIn(inner, { BARDO_TEST_FAULT: "journal" }, "--name", "Inner").status,
    ).toBe(86);
    const r = initIn(inner, {}, "--here");
    expect(jsonOf(r.stdout)).toMatchObject({
      ok: true,
      warnings: [expect.objectContaining({ code: "NESTED_CAMPAIGN" })],
    });
  });
});

describe("files Bardo cannot read (issue #125)", () => {
  /** chmod and a link to itself: not on Windows, and root reads a file of mode 0 all the same. */
  const noChmod = process.platform === "win32" || process.getuid?.() === 0;
  /** A GM-only table and a GM-only thread, each linked out of the campaign. */
  const linkedSecrets = async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    const dir = campaign();
    const entries = ["--entry", "a", "--entry", "b"];
    for (const args of [
      ["module", "on", "exploration", "items"],
      ["table", "add", "abbess-plot", "--gm", "--name", "Abbess", ...entries],
      ["table", "add", "inner", "--name", "Inner", ...entries],
    ])
      expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);
    const thread = await bardoIn(
      dir,
      ...["thread", "add", "The abbess plots", "--gm", "--json"],
    );
    const th = String(dataOf(thread).threadId);
    expect(th).toMatch(/^th[0-9a-f]{12}$/);
    const linked = ["tables/abbess-plot.md", `story/threads/${th}.md`];
    for (const rel of linked) linkOut(dir, out, rel);
    return { dir, th, linked };
  };
  it(
    "the party's commands name a linked GM-only table or thread by its kind alone, read or write, text or --json; --gm names it",
    async () => {
      const { dir, th, linked } = await linkedSecrets();
      const leak = new RegExp(`abbess|tables/|story/|\\b${th}\\b`, "i");
      // every command that reads the tables or the threads, the rest of the party's reads, and
      // those that write
      const refused = [
        ["table", "list"],
        ["table", "show", "inner"],
        ["table", "roll", "inner"],
        ["thread", "list"],
        ["clue", "list"],
        ["search", "abbess"],
        ["brief"],
        ["quest", "show", "q0"],
        ["clock"],
        ["item"],
        ["thread", "add", "Who rang?"],
        ["clue", "add", "A rope"],
        ["table", "add", "outer", "--name", "Outer", "--entry", "x"],
      ];
      const read = [
        ["scene"],
        ["history"],
        ["map"],
        ["quest", "list"],
        ["rules", "list"],
        ["faction"],
        ["time"],
        ["check"],
        ["record", "The bell rings."],
      ];
      for (const args of [...refused, ...read])
        for (const json of [false, true]) {
          const r = await bardoIn(dir, ...args, ...(json ? ["--json"] : []));
          const what = `${args.join(" ")}${json ? " --json" : ""}`;
          expect(r.stdout + r.stderr, what).not.toMatch(leak);
          if (!refused.includes(args)) continue;
          expect(r.code, what).toBe(4);
          expect(r.stdout + r.stderr, what).toMatch(
            /BAD_FILE: (A table's file|A story file) leads outside the campaign through a symbolic link\. bardo check --gm names it\.|"code":"BAD_FILE","message":"(A table's file|A story file) leads outside/,
          );
        }
      // the GM's view names the file, as before
      const gmTables = await bardoIn(dir, "table", "list", "--gm");
      expect(gmTables.stdout + gmTables.stderr).toContain(
        `${linked[0]} leads outside the campaign`,
      );
      const gmThreads = await bardoIn(dir, "thread", "list", "--gm", "--json");
      expect(gmThreads.json?.error).toMatchObject({
        code: "BAD_FILE",
        message: `${linked[1]} leads outside the campaign through a symbolic link.`,
      });
    },
    60_000 * SLOW,
  );
  it.skipIf(noChmod)(
    "a file Bardo may not open, or a link to itself, is BAD_FILE with its campaign path, never INTERNAL with the machine's (party: its kind)",
    async () => {
      const dir = campaign();
      writeFileSync(
        join(dir, "npcs/sister-ide.md"),
        '---\nbardo: npc\nid: sister-ide\nname: "Sister Ide"\nshown_as: "a grey nun"\nat: lantern-inn\n---\n',
      );
      expect((await bardoIn(dir, "check", "--accept")).code).toBe(0);
      symlinkSync("loop.md", join(dir, "things/loop.md"));
      // a link to a name longer than the file system takes: ENAMETOOLONG
      symlinkSync("x".repeat(300), join(dir, "things/far.md"));
      const sister = join(dir, "npcs/sister-ide.md");
      chmodSync(sister, 0);
      try {
        const replies: Ran[] = [];
        const party = await bardoIn(dir, "check", "--json");
        replies.push(party);
        expect(party.code, party.stdout).toBe(2);
        expect(dataOf(party).errors).toEqual([
          {
            code: "BAD_FILE",
            message: expect.stringMatching(
              /^An entity file cannot be read: Bardo may not read it \(permission denied\)\./,
            ),
            path: "an entity file",
          },
          {
            code: "BAD_FILE",
            message: expect.stringMatching(
              /^An entity file cannot be read: the path its link leads to is too long\./,
            ),
            path: "an entity file",
          },
          {
            code: "BAD_FILE",
            message: expect.stringMatching(
              /^An entity file cannot be read: its symbolic links do not end\./,
            ),
            path: "an entity file",
          },
        ]);
        expect(party.stdout).not.toMatch(/sister|grey nun|loop|\bfar\b/i);
        const gm = await bardoIn(dir, "check", "--gm", "--json");
        replies.push(gm);
        expect(
          dataOf(gm).errors?.map((e) => [e.code, e.path, e.message]),
        ).toEqual([
          [
            "BAD_FILE",
            "npcs/sister-ide.md",
            "npcs/sister-ide.md cannot be read: Bardo may not read it (permission denied). Give it read permission, and the folders it is in read and search (execute) permission, for the user who runs Bardo, then run bardo check.",
          ],
          [
            "BAD_FILE",
            "things/far.md",
            "things/far.md cannot be read: the path its link leads to is too long. Replace the link with a real file.",
          ],
          [
            "BAD_FILE",
            "things/loop.md",
            "things/loop.md cannot be read: its symbolic links do not end. Replace the link with a real file.",
          ],
        ]);
        // any command, party or GM: the store's refusal, never INTERNAL
        for (const args of [["scene"], ["scene", "--gm"], ["record", "x"]]) {
          const r = await bardoIn(dir, ...args, "--json");
          replies.push(r);
          expect(r.code, args.join(" ")).toBe(4);
          expect(r.json?.error, args.join(" ")).toMatchObject({
            code: "BAD_FILE",
          });
        }
        const gmScene = await bardoIn(dir, "scene", "--gm");
        expect(gmScene.stderr).toContain(
          "npcs/sister-ide.md cannot be read: Bardo may not read it (permission denied).",
        );
        replies.push(gmScene);
        for (const r of replies) {
          expect(r.stdout + r.stderr).not.toContain(dir);
          expect(r.stdout + r.stderr).not.toMatch(
            /EACCES|ELOOP|ENAMETOOLONG|INTERNAL/,
          );
        }
        // a table Bardo may not open: the party's table list names it as a linked one is
        chmodSync(sister, 0o644);
        unlinkSync(join(dir, "things/loop.md"));
        unlinkSync(join(dir, "things/far.md"));
        const table = ["table", "add", "abbess-plot", "--gm", "--name", "P"];
        expect(
          (await bardoIn(dir, ...table, "--entry", "a", "--entry", "b")).code,
        ).toBe(0);
        chmodSync(join(dir, "tables/abbess-plot.md"), 0);
        const list = await bardoIn(dir, "table", "list");
        expect(list.code, list.stdout).toBe(4);
        expect(list.stderr).toContain(
          "BAD_FILE: A table's file cannot be read: Bardo may not read it (permission denied). bardo check --gm names it.",
        );
        expect(list.stdout + list.stderr).not.toMatch(/abbess|tables\//);
        chmodSync(join(dir, "tables/abbess-plot.md"), 0o644);
      } finally {
        chmodSync(sister, 0o644);
      }
    },
  );
  it("check --gm keeps the story warnings while an entity file is linked out, and invents none about it", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    const dir = campaign();
    for (const args of [
      [
        "thread",
        "add",
        "Whose key?",
        "--about",
        "brass-key",
        "--about",
        "hollis",
      ],
      ["thread", "add", "Who rang?"],
    ])
      expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);
    // by hand: the second thread is about an entity there is none of
    const th2 = join(
      dir,
      "story/threads",
      `${readdirSync(join(dir, "story/threads")).find((n) => readFileSync(join(dir, "story/threads", n), "utf8").includes("Who rang?"))}`,
    );
    writeFileSync(
      th2,
      readFileSync(th2, "utf8").replace(" -->", " about:ghost -->"),
    );
    for (const args of [
      ["time", "advance", "15d"],
      ["check", "--accept"],
    ])
      expect((await bardoIn(dir, ...args)).code, args.join(" ")).toBe(0);
    const warned = async () => {
      const r = await bardoIn(dir, "check", "--gm", "--json");
      return {
        r,
        codes: (dataOf(r).warnings as { code: string; path?: string }[])
          .map((w) => [w.code, w.path])
          .sort(),
      };
    };
    const before = await warned();
    expect(before.r.code, before.r.stdout).toBe(0);
    // a thread's id is a hash of its event, so the files sort in no order of their making
    const threadFile = (text: string) =>
      `story/threads/${readdirSync(join(dir, "story/threads")).find((n) => readFileSync(join(dir, "story/threads", n), "utf8").includes(text))}`;
    const first = threadFile("Whose key?");
    const second = threadFile("Who rang?");
    expect(before.codes).toEqual(
      [
        ["QUEST_STALLED", "story/quests.md"],
        ["THREAD_STALLED", first],
        ["THREAD_STALLED", second],
        ["UNKNOWN_REFERENCE", second],
      ].sort(),
    );
    linkOut(dir, out, "things/brass-key.md");
    const after = await warned();
    expect(after.r.code, after.r.stdout).toBe(2);
    expect(dataOf(after.r).errors?.map((e) => [e.code, e.path])).toEqual([
      ["BAD_FILE", "things/brass-key.md"],
    ]);
    // the same warnings: th1 is about the key, which is there unread, so none is added
    expect(after.codes).toEqual(before.codes);
  });
  it("check --gm with an empty log and an entity folder linked out: nothing of what may be in it, the rest as before", async () => {
    const out = tempDir("bardo-outside-");
    made.push(join(out, "x"));
    for (const folder of ["characters", "places", "npcs"]) {
      const dir = campaign();
      // an NPC whose at: names nothing: it stands at a place, so only places/ may hold it
      writeFileSync(
        join(dir, "npcs/lost.md"),
        '---\nbardo: npc\nid: lost\nname: "Lost"\nat: nowhere\n---\n',
      );
      linkOut(dir, out, folder);
      const r = await bardoIn(dir, "check", "--gm", "--json");
      expect(r.code, r.stdout).toBe(2);
      expect(dataOf(r).warnings, folder).toEqual([]);
      expect(
        dataOf(r).errors?.map((e) => [
          e.code,
          e.path ?? e.message.split(" ")[0],
        ]),
        folder,
      ).toEqual([
        ["BAD_FILE", `${folder}/`],
        ...(folder === "characters"
          ? [["UNKNOWN_REFERENCE", "npcs/lost.md"]]
          : []),
      ]);
    }
  });
});

describe("files Bardo cannot read or write, GM side (issue #125 review)", () => {
  const noChmod = process.platform === "win32" || process.getuid?.() === 0;
  /** Runs `body` with `rel` of `dir` at `mode`, then puts the mode back. */
  const withMode = async (
    dir: string,
    rel: string,
    mode: number,
    body: () => Promise<void>,
  ) => {
    const was = statSync(join(dir, rel)).mode & 0o777;
    chmodSync(join(dir, rel), mode);
    try {
      await body();
    } finally {
      chmodSync(join(dir, rel), was);
    }
  };
  const errorsOf = (r: Ran) =>
    dataOf(r).errors?.map((e) => [e.code, e.message.split(":")[0]]);
  it("a file in a folder's place is BAD_FILE naming the folder, in check and in any command", async () => {
    const dir = campaign();
    cleanup(join(dir, "tables"));
    writeFileSync(join(dir, "tables"), "hi\n");
    const gm = await bardoIn(dir, "check", "--gm", "--json");
    expect(gm.code, gm.stdout).toBe(2);
    expect(dataOf(gm).errors).toEqual([
      {
        code: "BAD_FILE",
        message:
          "tables/ cannot be listed: it, or a folder above it, is a file. Move the file away, then run bardo check.",
      },
    ]);
    for (const args of [
      ["table", "list", "--gm"],
      ["table", "list"],
      ["table", "add", "x", "--name", "X", "--entry", "a", "--entry", "b"],
    ]) {
      const r = await bardoIn(dir, ...args, "--json");
      expect(r.code, args.join(" ")).toBe(4);
      expect(r.json?.error, args.join(" ")).toEqual({
        code: "BAD_FILE",
        message:
          "tables/ cannot be listed: it, or a folder above it, is a file.",
        hint: "Move the file away, then run bardo check.",
      });
    }
  });
  it.skipIf(noChmod)(
    "a write Bardo may not make names the campaign file, kind-only for the party, and check names a folder it cannot write into",
    async () => {
      const dir = campaign();
      expect((await bardoIn(dir, "record", "The bell rings.")).code).toBe(0);
      await withMode(dir, "knowledge", 0o555, async () => {
        const gm = await bardoIn(dir, "check", "--gm", "--json");
        expect(errorsOf(gm)).toEqual([
          ["BAD_FILE", "knowledge/ cannot be written"],
        ]);
        const party = await bardoIn(dir, "record", "Again.", "--json");
        expect(party.code, party.stdout).toBe(5);
        expect(party.json?.error).toMatchObject({
          code: "INTERNAL",
          message:
            "A knowledge file cannot be written: Bardo may not write there (permission denied). bardo check --gm names it.",
        });
        expect(party.stdout).not.toMatch(/knowledge\/|EACCES/);
        expect(party.stdout).not.toContain(dir);
      });
      // the stopped record is finished by the next command, once the folder can be written
      expect((await bardoIn(dir, "check", "--json")).json?.error).toMatchObject(
        { code: "PENDING_RECOVERY" },
      );
      expect((await bardoIn(dir, "history")).code).toBe(0);
      await withMode(dir, ".bardo", 0o555, async () => {
        for (const args of [
          ["record", "x"],
          ["check", "--gm"],
        ]) {
          const r = await bardoIn(dir, ...args, "--json");
          expect(r.code, args.join(" ")).toBe(5);
          expect(r.json?.error, args.join(" ")).toMatchObject({
            code: "INTERNAL",
            message:
              ".bardo/lock cannot be written: Bardo may not write there (permission denied).",
          });
        }
      });
    },
  );
  it.skipIf(noChmod)(
    "a folder Bardo may read but not search: BAD_FILE naming its file, party and GM, never INTERNAL",
    async () => {
      const dir = campaign();
      await withMode(dir, "npcs", 0o644, async () => {
        const gm = await bardoIn(dir, "scene", "--gm", "--json");
        expect(gm.code, gm.stdout).toBe(4);
        expect(gm.json?.error).toMatchObject({
          code: "BAD_FILE",
          message:
            "npcs/hollis.md cannot be read: Bardo may not read it (permission denied).",
        });
        for (const args of [["scene"], ["record", "x"]]) {
          const r = await bardoIn(dir, ...args, "--json");
          expect(r.code, args.join(" ")).toBe(4);
          expect(r.json?.error, args.join(" ")).toMatchObject({
            code: "BAD_FILE",
          });
        }
        const check = await bardoIn(dir, "check", "--gm", "--json");
        expect(errorsOf(check)).toEqual([
          ["BAD_FILE", "npcs/hollis.md cannot be read"],
          ["BAD_FILE", "npcs/hooded-pilgrim.md cannot be read"],
          ["BAD_FILE", "npcs/ cannot be written"],
        ]);
      });
    },
  );
  it.skipIf(noChmod)(
    "an event log Bardo may not read is reported as such, never read as empty, and nothing is written past it",
    async () => {
      const dir = campaign();
      for (const text of ["One.", "Two.", "Three."])
        expect((await bardoIn(dir, "record", text)).code).toBe(0);
      const state = readFileSync(join(dir, ".bardo/state.json"), "utf8");
      await withMode(dir, ".bardo/events.jsonl", 0, async () => {
        for (const mode of [[], ["--gm"]]) {
          const r = await bardoIn(dir, "check", ...mode, "--json");
          expect(r.code, r.stdout).toBe(2);
          expect(dataOf(r).errors, mode.join(" ")).toEqual([
            {
              code: "BAD_FILE",
              message:
                ".bardo/events.jsonl cannot be read: Bardo may not read it (permission denied). Give it read permission, and the folders it is in read and search (execute) permission, for the user who runs Bardo, then run bardo check.",
            },
          ]);
          // no count of events it could not read
          expect(dataOf(r)).toHaveProperty("counts");
          expect(dataOf(r)).not.toHaveProperty("counts.events");
        }
        for (const args of [
          ["record", "x"],
          ["record", "x", "--gm-reply"],
        ]) {
          const r = await bardoIn(dir, ...args, "--json");
          expect(r.code, args.join(" ")).toBe(4);
        }
        expect(readFileSync(join(dir, ".bardo/state.json"), "utf8")).toBe(
          state,
        );
        expect(existsSync(join(dir, ".bardo/pending.json"))).toBe(false);
        // with the state gone too, a command makes no new one
        renameSync(join(dir, ".bardo/state.json"), join(dir, "state.away"));
        expect((await bardoIn(dir, "record", "y")).code).toBe(4);
        expect(existsSync(join(dir, ".bardo/state.json"))).toBe(false);
        expect(existsSync(join(dir, ".bardo/pending.json"))).toBe(false);
        renameSync(join(dir, "state.away"), join(dir, ".bardo/state.json"));
      });
      expect((await bardoIn(dir, "check", "--json")).json?.ok).toBe(true);
    },
  );
  it.skipIf(noChmod)(
    "the party's check gives one line for files of a kind that fail alike; the GM's one per file",
    async () => {
      const dir = campaign();
      expect((await bardoIn(dir, "module", "on", "factions")).code).toBe(0);
      for (const name of ["Black Hand", "Grey Veil", "Red Oath"])
        expect((await bardoIn(dir, "add", "faction", name, "--gm")).code).toBe(
          0,
        );
      await withMode(dir, "factions", 0o644, async () => {
        const party = await bardoIn(dir, "check", "--json");
        expect(errorsOf(party)).toEqual([
          ["BAD_FILE", "An entity file cannot be read"],
          ["BAD_FILE", "factions/ cannot be written"],
        ]);
        expect(party.stdout).not.toMatch(/black|grey|red/i);
        const gm = await bardoIn(dir, "check", "--gm", "--json");
        expect(errorsOf(gm)).toEqual([
          ["BAD_FILE", "factions/black-hand.md cannot be read"],
          ["BAD_FILE", "factions/grey-veil.md cannot be read"],
          ["BAD_FILE", "factions/red-oath.md cannot be read"],
          ["BAD_FILE", "factions/ cannot be written"],
        ]);
      });
    },
  );
  it("check's story warnings read factions/ as the store does: a file of another kind there is no entity", async () => {
    const dir = campaign();
    mkdirSync(join(dir, "factions"));
    writeFileSync(
      join(dir, "factions/old-hall.md"),
      '---\nbardo: place\nid: old-hall\nname: "Old Hall"\n---\n',
    );
    expect(
      (await bardoIn(dir, "thread", "add", "Who rang?", "--json")).code,
    ).toBe(0);
    const th = join(
      dir,
      "story/threads",
      `${readdirSync(join(dir, "story/threads"))[0]}`,
    );
    writeFileSync(
      th,
      readFileSync(th, "utf8").replace(" -->", " about:old-hall -->"),
    );
    const r = await bardoIn(dir, "check", "--gm", "--json");
    const warnings = (dataOf(r).warnings as { code: string; path?: string }[])
      .map((w) => [w.code, w.path])
      .sort();
    expect(warnings).toContainEqual([
      "UNKNOWN_REFERENCE",
      `story/threads/${readdirSync(join(dir, "story/threads"))[0]}`,
    ]);
    expect(warnings).toContainEqual([
      "FACTIONS_FOLDER",
      "factions/old-hall.md",
    ]);
  });
});
