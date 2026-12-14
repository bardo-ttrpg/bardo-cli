// Mutation tests for store.ts (#60): what the store's own exports and the files it guards do.
// In-process, no build needed. Fixtures are built in beforeEach so a mutant that crashes the
// setup counts as killed.

import { execFileSync } from "node:child_process";
import fs, {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { hostname } from "node:os";
import { join } from "node:path";
import {
  defaultEngine,
  engineHash,
  INDEX_SHARDS,
  type IndexEntry,
  knowledgePath,
  MAX_ENTITIES,
  modulesOn,
  type Plan,
  parseConfig,
  parseShard,
  plan,
  type RollDraft,
  renderGuide,
  sessionPartPath,
  sessionPath,
  shardPath,
  UNDO_KEEP,
  undoBlobPath,
} from "@bardo/core";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, FileSystem, Layer, Path, PlatformError } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import pkg from "../package.json" with { type: "json" };
import { sha256Hex } from "../src/hash.ts";
import { startOf } from "../src/lock.ts";
import {
  fileFailure,
  keeper,
  locateCampaign,
  NAMED_FOLDER_TEXTS,
  openStore,
  SECRET_STATE_KEY,
  type StoreOptions,
  secretInvalid,
} from "../src/store.ts";
import { guideBody } from "../src/templates/guide.ts";
import {
  bardoIn,
  cleanup,
  copyExample as copyExampleHere,
  copyShippedExample as copyShippedHere,
  PID_NS,
  tempDir,
} from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
const scratch = () => {
  const d = tempDir("bardo-s60-");
  made.push(d);
  return d;
};
// a copy is made in a folder of its own: that folder is what goes
const copyExample = (secret = true) => {
  const d = copyExampleHere(secret);
  made.push(join(d, ".."));
  return d;
};
const copyShippedExample = () => {
  const d = copyShippedHere();
  made.push(join(d, ".."));
  return d;
};
afterEach(() => {
  for (const d of made.splice(0)) cleanup(d);
});

const secretOf = (ctx: { secret?: () => string }) => {
  if (!ctx.secret) throw new Error("the commit has no secret");
  return ctx.secret();
};

const deadPidNow = () =>
  Number(
    execFileSync(
      process.execPath,
      ["-e", "process.stdout.write(String(process.pid))"],
      { encoding: "utf8", timeout: 20_000 * SLOW },
    ),
  );

const run = <A, E>(e: Effect.Effect<A, E, unknown>) =>
  Effect.runPromise(
    e.pipe(Effect.provide(NodeServices.layer)) as Effect.Effect<A, E, never>,
  );
const fail = async <A, E>(e: Effect.Effect<A, E, unknown>) => {
  const r = await run(Effect.result(e));
  if (r._tag === "Success") throw new Error("expected a failure");
  return r.failure as {
    code: string;
    message: string;
    hint: string | null;
    path?: string;
  };
};
const errno = (code: string, syscall = "open") =>
  Object.assign(new Error(`${code}: boom, ${syscall} '/abs/secret/path'`), {
    code,
    syscall,
  });

describe("fileFailure", () => {
  it("passes a BardoError through untouched", () => {
    const e = fileFailure("a.md", "read", errno("ENOENT"));
    expect(fileFailure("b.md", "write", e)).toBe(e);
  });

  it("names a failure with no errno as INTERNAL, without the machine's path", () => {
    const e = fileFailure("a.md", "read", new Error("plain /abs/x"));
    expect(e).toMatchObject({
      code: "INTERNAL",
      message: "File system error: plain /abs/x",
    });
  });

  it("a folder that is a file on a listing is BAD_FILE with the file's name", () => {
    expect(
      fileFailure("npcs/", "read", errno("ENOTDIR", "scandir")),
    ).toMatchObject({
      code: "BAD_FILE",
      message: "npcs/ cannot be listed: it, or a folder above it, is a file.",
      hint: "Move the file away, then run bardo check.",
      path: "npcs/",
    });
    // a file's ENOTDIR, or a write's, is not that case
    expect(fileFailure("npcs/a.md", "read", errno("ENOTDIR"))).toMatchObject({
      code: "INTERNAL",
      message: "npcs/a.md could not be read: file system error ENOTDIR (open).",
    });
    expect(fileFailure("npcs/", "write", errno("ENOTDIR"))).toMatchObject({
      code: "INTERNAL",
      message: "npcs/ could not be written: file system error ENOTDIR (open).",
    });
  });

  const reasons: Record<string, string> = {
    EACCES: "Bardo may not read it (permission denied)",
    EPERM: "Bardo may not read it (operation not permitted)",
    ELOOP: "its symbolic links do not end",
    ENAMETOOLONG: "the path its link leads to is too long",
    EIO: "the disk gave an input/output error",
  };
  for (const [code, why] of Object.entries(reasons)) {
    it(`a read failing with ${code} is BAD_FILE, with the file hint for a file and the folder hint for a folder`, () => {
      const file = fileFailure("npcs/a.md", "read", errno(code), "linux");
      expect(file).toMatchObject({
        code: "BAD_FILE",
        message: `npcs/a.md cannot be read: ${why}.`,
        path: "npcs/a.md",
      });
      const folder = fileFailure("npcs/", "read", errno(code), "linux");
      expect(folder).toMatchObject({
        code: "BAD_FILE",
        message: `npcs/ cannot be read: ${why}.`,
        path: "npcs/",
      });
      if (code === "EACCES" || code === "EPERM") {
        expect(file.hint).toBe(
          "Give it read permission, and the folders it is in read and search (execute) permission, for the user who runs Bardo, then run bardo check.",
        );
        expect(folder.hint).toBe(
          "Give it read and search (execute) permission for the user who runs Bardo, then run bardo check.",
        );
      } else if (code === "EIO") {
        expect(file.hint).toBe(
          "Copy it back from a backup or version control, then run bardo check.",
        );
        expect(folder.hint).toBe(file.hint);
      } else {
        expect(file.hint).toBe("Replace the link with a real file.");
        expect(folder.hint).toBe("Replace the link with a real folder.");
      }
    });
  }

  it("a write failing for want of permission stays INTERNAL, with a hint for a file and one for a folder", () => {
    const reasonsW: Record<string, string> = {
      EACCES: "Bardo may not write there (permission denied)",
      EPERM: "Bardo may not write there (operation not permitted)",
      EROFS: "the file system is read-only",
    };
    for (const [code, why] of Object.entries(reasonsW)) {
      const file = fileFailure("npcs/a.md", "write", errno(code), "linux");
      expect(file).toMatchObject({
        code: "INTERNAL",
        message: `npcs/a.md cannot be written: ${why}.`,
        path: "npcs/a.md",
      });
      expect(file.hint).toBe(
        "Give the folder it is in write and search (execute) permission, and the file write permission, for the user who runs Bardo, then run bardo check before anything else: it says whether the command stopped part-way, which the next command finishes, or changed nothing.",
      );
      const folder = fileFailure("npcs/", "write", errno(code), "linux");
      expect(folder.message).toBe(`npcs/ cannot be written: ${why}.`);
      expect(folder.hint).toBe(
        "Give it write and search (execute) permission for the user who runs Bardo, then run bardo check before anything else: it says whether the command stopped part-way, which the next command finishes, or changed nothing.",
      );
    }
    // a read is not told it cannot be written, and EROFS is no read failure
    expect(fileFailure("a.md", "read", errno("EROFS"))).toMatchObject({
      code: "INTERNAL",
      message: "a.md could not be read: file system error EROFS (open).",
    });
    expect(fileFailure("a.md", "write", errno("EIO"))).toMatchObject({
      code: "INTERNAL",
      message: "a.md could not be written: file system error EIO (open).",
    });
  });

  it("on Windows an EPERM write is no permission either, and other codes still are", () => {
    expect(
      fileFailure("a.md", "write", errno("EACCES"), "win32"),
    ).toMatchObject({
      message:
        "a.md cannot be written: Bardo may not write there (permission denied).",
    });
    expect(fileFailure("a.md", "read", errno("EACCES"), "win32")).toMatchObject(
      {
        code: "BAD_FILE",
      },
    );
  });

  it("reads the errno through an Effect PlatformError's cause", () => {
    const wrapped = {
      _tag: "PlatformError",
      reason: { _tag: "PermissionDenied", cause: errno("EACCES") },
    };
    expect(fileFailure("a.md", "read", wrapped)).toMatchObject({
      code: "BAD_FILE",
      message:
        "a.md cannot be read: Bardo may not read it (permission denied).",
    });
  });
});

describe("keeper", () => {
  const make = (text: string) => () => ({ text });
  it("keeps what it holds while it is within both limits and hands back the previous parse", () => {
    const keep = keeper({ files: 2, chars: 10 });
    const seen: unknown[] = [];
    const a = keep("a", (prev) => {
      seen.push(prev);
      return { text: "aaa" };
    });
    const a2 = keep("a", (prev) => {
      seen.push(prev);
      return prev ?? { text: "zzz" };
    });
    expect(a2).toBe(a);
    expect(seen).toEqual([undefined, a]);
  });

  it("keeps exactly as many files as the limit", () => {
    const keep = keeper({ files: 2, chars: 100 });
    keep("a", make("1"));
    keep("b", make("2"));
    let seen: unknown;
    keep("a", (prev) => {
      seen = prev;
      return { text: "1" };
    });
    expect(seen).toEqual({ text: "1" });
    keep("b", (prev) => {
      seen = prev;
      return { text: "2" };
    });
    expect(seen).toEqual({ text: "2" });
  });

  it("drops the least recently used past the file limit, and counts a replaced text once", () => {
    const keep = keeper({ files: 2, chars: 100 });
    keep("a", make("1"));
    keep("b", make("2"));
    keep("a", make("1")); // a is now the most recent
    keep("c", make("3")); // evicts b
    let sawB: unknown = "unset";
    keep("b", (prev) => {
      sawB = prev;
      return { text: "2" };
    });
    expect(sawB).toBeUndefined();
    let sawC: unknown = "unset";
    keep("c", (prev) => {
      sawC = prev;
      return { text: "3" };
    });
    expect(sawC).toEqual({ text: "3" });
  });

  it("drops by the character limit, oldest first, and stops as soon as it is within", () => {
    const keep = keeper({ files: 10, chars: 10 });
    keep("a", make("aaaa")); // 4
    keep("b", make("bbbb")); // 8
    keep("c", make("cc")); // 10: exactly the limit, which is within it
    const seen: Record<string, unknown> = {};
    const probe = (k: string, t: string) =>
      keep(k, (prev) => {
        seen[k] = prev;
        return { text: t };
      });
    probe("a", "aaaa"); // a is the newest now: the order is b, c, a
    expect(seen.a).toEqual({ text: "aaaa" });
    keep("d", make("d")); // 11: b, the oldest, goes and no more
    probe("c", "cc");
    expect(seen.c).toEqual({ text: "cc" });
    probe("a", "aaaa");
    expect(seen.a).toEqual({ text: "aaaa" });
    probe("b", "bbbb");
    expect(seen.b).toBeUndefined();
  });

  it("subtracts a replaced text's length, so a text that grew and shrank does not push others out", () => {
    const keep = keeper({ files: 10, chars: 10 });
    keep("a", make("aaaaaa")); // 6
    keep("a", make("aa")); // 2
    keep("b", make("bbbbbbbb")); // 10: within, so a stays
    let seen: unknown = "unset";
    keep("a", (prev) => {
      seen = prev;
      return { text: "aa" };
    });
    expect(seen).toEqual({ text: "aa" });
  });

  it("evicts its own newest entry when it alone is over the limit", () => {
    const keep = keeper({ files: 10, chars: 3 });
    const v = keep("a", make("aaaaaa"));
    expect(v).toEqual({ text: "aaaaaa" });
    let seen: unknown = "unset";
    keep("a", (prev) => {
      seen = prev;
      return { text: "x" };
    });
    expect(seen).toBeUndefined();
  });
});

describe("secretInvalid", () => {
  const st = (secret?: unknown) => ({
    bardo: 1 as const,
    revision: 0,
    clock: 0,
    ...(secret === undefined ? {} : { [SECRET_STATE_KEY]: secret }),
  });
  it("is false for no secret and for 32 to 128 lowercase hex digits", () => {
    expect(SECRET_STATE_KEY).toBe("secret");
    expect(secretInvalid(st())).toBe(false);
    expect(secretInvalid(st("a".repeat(32)))).toBe(false);
    expect(secretInvalid(st("0123456789abcdef".repeat(8)))).toBe(false);
  });
  it("is true for anything else", () => {
    for (const bad of [
      "a".repeat(31),
      "a".repeat(129),
      "A".repeat(32),
      "g".repeat(32),
      `${"a".repeat(32)}\n`,
      `x${"a".repeat(32)}`,
      42,
      null,
      "",
    ])
      expect(secretInvalid(st(bad)), String(bad)).toBe(true);
  });
});

describe("locateCampaign", () => {
  it("finds the nearest folder holding bardo.json, from cwd up, before BARDO_CAMPAIGN", async () => {
    const d = scratch();
    mkdirSync(join(d, "a/b/c"), { recursive: true });
    mkdirSync(join(d, "other"));
    writeFileSync(join(d, "a/bardo.json"), "{}");
    writeFileSync(join(d, "other/bardo.json"), "{}");
    expect(await run(locateCampaign(null, null, join(d, "a/b/c")))).toBe(
      join(d, "a"),
    );
    expect(
      await run(locateCampaign(null, join(d, "other"), join(d, "a/b"))),
    ).toBe(join(d, "a"));
    expect(
      await run(locateCampaign(null, join(d, "other"), join(d, "a"))),
    ).toBe(join(d, "a"));
  });

  it("falls back to BARDO_CAMPAIGN, resolved against cwd, when no folder above holds one", async () => {
    const d = scratch();
    mkdirSync(join(d, "x/y"), { recursive: true });
    mkdirSync(join(d, "camp"));
    writeFileSync(join(d, "camp/bardo.json"), "{}");
    expect(await run(locateCampaign(null, "../../camp", join(d, "x/y")))).toBe(
      join(d, "camp"),
    );
  });

  it("the flag beats the folder you stand in and the variable", async () => {
    const d = scratch();
    mkdirSync(join(d, "here"));
    mkdirSync(join(d, "there"));
    writeFileSync(join(d, "here/bardo.json"), "{}");
    writeFileSync(join(d, "there/bardo.json"), "{}");
    expect(
      await run(locateCampaign("../there", join(d, "here"), join(d, "here"))),
    ).toBe(join(d, "there"));
  });

  it("names why a flag or variable's folder is no campaign, with no path", async () => {
    const d = scratch();
    mkdirSync(join(d, "empty"));
    writeFileSync(join(d, "afile"), "x");
    const cases: [string | null, string | null, string, string, string][] = [
      [
        "nope",
        null,
        "--campaign",
        "missing",
        "The folder --campaign names does not exist.",
      ],
      [
        "empty",
        null,
        "--campaign",
        "empty",
        "The folder --campaign names holds no bardo.json.",
      ],
      [
        "afile",
        null,
        "--campaign",
        "file",
        "The folder --campaign names is a file, not a campaign folder.",
      ],
      [
        null,
        "nope",
        "BARDO_CAMPAIGN",
        "missing",
        "The folder BARDO_CAMPAIGN names does not exist.",
      ],
      [
        null,
        "empty",
        "BARDO_CAMPAIGN",
        "empty",
        "The folder BARDO_CAMPAIGN names holds no bardo.json.",
      ],
      [
        null,
        "afile",
        "BARDO_CAMPAIGN",
        "file",
        "The folder BARDO_CAMPAIGN names is a file, not a campaign folder.",
      ],
    ];
    for (const [flag, env, source, , message] of cases) {
      const e = await fail(locateCampaign(flag, env, d));
      expect(e.code).toBe("NO_CAMPAIGN");
      expect(e.message).toBe(message);
      expect(e.hint).toBe(
        `Check the folder ${source} names: bardo init makes a campaign in a new or empty folder (--here for one that holds other files).`,
      );
      expect(NAMED_FOLDER_TEXTS.has(e.message)).toBe(true);
      expect(NAMED_FOLDER_TEXTS.has(e.hint ?? "")).toBe(true);
    }
    expect(NAMED_FOLDER_TEXTS.size).toBe(8);
  });

  it("is a plain NO_CAMPAIGN when nothing names or holds one", async () => {
    const d = scratch();
    const e = await fail(locateCampaign(null, null, d));
    expect(e.code).toBe("NO_CAMPAIGN");
    expect(e.message).not.toMatch(/folder .* names/);
  });
});

// --- a campaign on disk ---------------------------------------------------------------------

const canLink = (() => {
  const d = tempDir("bardo-s60-link-");
  try {
    writeFileSync(join(d, "t"), "x");
    symlinkSync(join(d, "t"), join(d, "l"));
    return true;
  } catch {
    return false;
  } finally {
    cleanup(d);
  }
})();
const posix = process.platform !== "win32";
const mayChmod = posix && process.getuid?.() !== 0;

let dir = "";
let outside = "";
beforeEach(() => {
  dir = copyExample();
  outside = scratch();
});

const open = (options?: StoreOptions) => run(openStore(dir, options));
const NOON = new Date(2031, 5, 7, 12, 0, 0);
const at = (rel: string) => join(dir, rel);
const put = (rel: string, text: string) => {
  mkdirSync(join(at(rel), ".."), { recursive: true });
  writeFileSync(at(rel), text);
};
const text = (rel: string) => readFileSync(at(rel), "utf8");
const recordPlan = (summary: string, today = "x") =>
  plan({
    command: "record",
    summary,
    output: summary,
    changes: [{ path: sessionPath(today), content: `# ${summary}\n` }],
  });
const todayOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const recordAt = (summary: string) => recordPlan(summary, todayOf(NOON));

describe("reading", () => {
  it("refuses an unsafe path and returns null for a file that is not there", async () => {
    const s = await open();
    expect((await fail(s.read("../x.md"))).message).toBe(
      "Unsafe path ../x.md.",
    );
    expect(await run(s.read("story/none.md"))).toBeNull();
    expect(await run(s.read("npcs/hollis.md"))).toBe(text("npcs/hollis.md"));
  });

  it("refuses what is not a regular file, with the session-zero hint for session zero", async () => {
    mkdirSync(at("story/quests2.md"), { recursive: true });
    mkdirSync(at("story/session-zero.md"), { recursive: true });
    const s = await open();
    const e = await fail(s.read("story/quests2.md"));
    expect(e).toMatchObject({
      code: "BAD_FILE",
      message: "story/quests2.md is not a regular file.",
      hint: "Replace it with a real file, or remove it.",
      path: "story/quests2.md",
    });
    const z = await fail(s.read("story/session-zero.md"));
    expect(z.hint).toBe(
      "Replace it with the real session-zero file; Bardo writes it anew with the next bardo setup answer once it is gone. Neither finishes session zero.",
    );
  });

  it("refuses a file over its cap, naming the cap in whole megabytes", async () => {
    writeFileSync(
      at(".bardo/state.json"),
      Buffer.alloc(4 * 1024 * 1024 + 1, 0x20),
    );
    const s = await open();
    const e = await fail(s.readRaw(".bardo/state.json"));
    expect(e).toMatchObject({
      code: "BAD_FILE",
      message: ".bardo/state.json is larger than 4 MB.",
      hint: "Fix the file by hand, then run bardo check.",
      path: ".bardo/state.json",
    });
    writeFileSync(at(".bardo/state.json"), Buffer.alloc(4 * 1024 * 1024, 0x20));
    expect(
      (await run((await open()).readRaw(".bardo/state.json")))?.length,
    ).toBe(4 * 1024 * 1024);
  });

  it.skipIf(!canLink)(
    "refuses a file or a folder that leads outside through a link",
    async () => {
      writeFileSync(join(outside, "x.md"), "secret");
      mkdirSync(join(outside, "folder"));
      symlinkSync(join(outside, "x.md"), at("story/leak.md"));
      rmSync(at("places"), { recursive: true });
      symlinkSync(join(outside, "folder"), at("places"), "dir");
      const s = await open();
      expect(await fail(s.read("story/leak.md"))).toMatchObject({
        code: "BAD_FILE",
        message:
          "story/leak.md leads outside the campaign through a symbolic link.",
        hint: "Replace the link with a real file or folder.",
        path: "story/leak.md",
      });
      expect(await fail(s.listMarkdown("places"))).toMatchObject({
        code: "BAD_FILE",
        message: "places/ leads outside the campaign through a symbolic link.",
        hint: "Replace the link with a real folder.",
      });
    },
  );

  it.skipIf(!canLink)(
    "follows a link that stays inside the campaign",
    async () => {
      symlinkSync(at("npcs/hollis.md"), at("story/inside.md"));
      const s = await open();
      expect(await run(s.read("story/inside.md"))).toBe(text("npcs/hollis.md"));
    },
  );

  it("lists a folder's Markdown names sorted, leaving out other files and dot files", async () => {
    put("story/b.md", "b");
    put("story/a.md", "a");
    put("story/.hidden.md", "h");
    put("story/c.txt", "c");
    const s = await open();
    expect(await run(s.listMarkdown("story"))).toEqual([
      "a.md",
      "b.md",
      "quests.md",
    ]);
    expect(await run(s.listMarkdown("nonesuch"))).toEqual([]);
  });

  it("says a folder that is a file cannot be listed", async () => {
    rmSync(at("things"), { recursive: true });
    writeFileSync(at("things"), "x");
    const s = await open();
    expect(await fail(s.listMarkdown("things"))).toMatchObject({
      code: "BAD_FILE",
      message: "things/ cannot be listed: it, or a folder above it, is a file.",
    });
  });
});

describe("the campaign config", () => {
  it("is NO_CAMPAIGN without bardo.json", async () => {
    rmSync(at("bardo.json"));
    expect((await fail((await open()).config)).code).toBe("NO_CAMPAIGN");
  });
  it("says a damaged one is BAD_CAMPAIGN, to be fixed by hand", async () => {
    put("bardo.json", "{not json");
    const e = await fail((await open()).config);
    expect(e.code).toBe("BAD_CAMPAIGN");
    expect(e.hint).toBe("Fix bardo.json by hand.");
  });
  it("says a campaign from a newer Bardo is CAMPAIGN_TOO_NEW and how to update", async () => {
    put("bardo.json", JSON.stringify({ bardo: 99, name: "x", party: [] }));
    const e = await fail((await open()).config);
    expect(e.code).toBe("CAMPAIGN_TOO_NEW");
    expect(e.hint).toBe(
      "Update Bardo (pnpm add -g @bardo-ttrpg/cli), then run the command again.",
    );
  });
  it("reads a good one", async () => {
    expect(await run((await open()).config)).toMatchObject({
      name: "The Millbrook Bell",
      party: ["wren", "tamsin"],
    });
  });
});

describe("entities", () => {
  it("finds one by id, null for an invalid or unknown id", async () => {
    const s = await open();
    expect((await run(s.entity("hollis")))?.path).toBe("npcs/hollis.md");
    expect((await run(s.entity("wren")))?.path).toBe("characters/wren.md");
    expect(await run(s.entity("nobody"))).toBeNull();
    expect(await run(s.entity("../npcs/hollis"))).toBeNull();
    expect(await run(s.entity("Hollis"))).toBeNull();
  });

  it("finds an entity whose file is not named after its id by scanning", async () => {
    put(
      "npcs/the-miller.md",
      '---\nbardo: npc\nid: miller\nname: "Miller"\nat: square\n---\n\nFlour.\n',
    );
    const s = await open();
    expect((await run(s.entity("miller")))?.path).toBe("npcs/the-miller.md");
    const all = await run(s.entities);
    expect(all.map.get("miller")?.path).toBe("npcs/the-miller.md");
    expect([...all.paths].sort()).toContain("npcs/the-miller.md");
    expect(all.paths.size).toBe(10);
    expect(all.map.size).toBe(10);
  });

  it("refuses a file that does not parse, naming the line", async () => {
    put("npcs/bad.md", "---\nbardo: npc\nid: bad\nname: [unclosed\n---\nx\n");
    const s = await open();
    const e = await fail(s.entities);
    expect(e).toMatchObject({ code: "BAD_FILE", path: "npcs/bad.md" });
    expect(e.message).toMatch(/^npcs\/bad\.md: .+ \(line \d+\)$/);
    expect(e.hint).toBe("Fix the file by hand, then run bardo check.");
    expect((await fail(s.entity("bad"))).code).toBe("BAD_FILE");
  });

  it("refuses two files that use one id, naming both", async () => {
    put("npcs/twin.md", text("npcs/hollis.md"));
    const s = await open();
    const e = await fail(s.entities);
    expect(e.message).toMatch(
      /^npcs\/(hollis|twin)\.md and npcs\/(hollis|twin)\.md both use the id hollis\.$/,
    );
  });

  it("refuses more files than it reads", async () => {
    // the cap is MAX_ENTITIES; a folder one over it is refused whole
    const { MAX_ENTITIES } = await import("@bardo/core");
    for (let i = 0; i <= MAX_ENTITIES; i++)
      writeFileSync(at(`things/t${i}.md`), "");
    const e = await fail((await open()).entities);
    expect(e.code).toBe("TOO_MANY_ENTITIES");
    expect(e.hint).toBe(
      "Remove or merge files in characters/, npcs/, places/, things/, factions/ by hand, then run bardo check.",
    );
    expect(e.message).toMatch(
      /^The entity folders hold [\d,]+ Markdown files; Bardo reads at most [\d,]+\.$/,
    );
  });
});

describe("knowledge files", () => {
  it("is empty when there is none", async () => {
    expect(await run((await open()).knowledge("wren"))).toEqual({
      path: knowledgePath("wren"),
      holder: "wren",
      text: null,
      claims: [],
    });
  });
  it("refuses one that does not parse, naming its issues", async () => {
    put(knowledgePath("wren"), "not a knowledge file\n");
    const e = await fail((await open()).knowledge("wren"));
    expect(e.code).toBe("BAD_FILE");
    expect(e.message).toMatch(
      new RegExp(`^${knowledgePath("wren")} does not parse \\(.+\\)\\.$`),
    );
    expect(e.hint).toBe("Run bardo check.");
    expect(e.path).toBe(knowledgePath("wren"));
  });
});

describe("state", () => {
  it("is a new campaign's while no event exists", async () => {
    rmSync(at(".bardo/state.json"));
    expect(await run((await open()).state)).toEqual({
      bardo: 1,
      revision: 0,
      clock: 0,
    });
  });
  it("refuses to start over when its file is gone but the log holds events", async () => {
    expect((await bardoIn(dir, "record", "One.")).code).toBe(0);
    rmSync(at(".bardo/state.json"));
    const e = await fail((await open()).state);
    expect(e).toMatchObject({
      code: "BAD_CAMPAIGN",
      message:
        ".bardo/state.json is missing, but the event log holds events: Bardo will not start the game state over.",
    });
    expect(e.hint).toMatch(
      /^Put \.bardo\/state\.json back from a backup or version control \(git\)\./,
    );
  });
  it("starts over when its file is gone and only a torn line or a pending journal is left", async () => {
    rmSync(at(".bardo/state.json"));
    put(".bardo/events.jsonl", '{"v":1,"seq"');
    expect(await run((await open()).state)).toEqual({
      bardo: 1,
      revision: 0,
      clock: 0,
    });
    put(".bardo/events.jsonl", "");
    expect(await run((await open()).state)).toMatchObject({ revision: 0 });
  });
  it("refuses a state file that cannot be read", async () => {
    put(".bardo/state.json", "nonsense");
    expect(await fail((await open()).state)).toMatchObject({
      code: "BAD_CAMPAIGN",
      message: ".bardo/state.json cannot be read.",
    });
  });
  it("refuses a log that is gone or holds no event while the state counts events", async () => {
    expect((await bardoIn(dir, "record", "One.")).code).toBe(0);
    const keep = text(".bardo/events.jsonl");
    rmSync(at(".bardo/events.jsonl"));
    const gone = await fail((await open()).state);
    expect(gone.code).toBe("BAD_CAMPAIGN");
    expect(gone.message).toBe(
      ".bardo/events.jsonl is missing, but .bardo/state.json says 1 event happened: Bardo will not start the log over.",
    );
    expect(gone.hint).toBe(
      "Put .bardo/events.jsonl back from a copy or version control.",
    );
    put(".bardo/events.jsonl", "\n");
    expect((await fail((await open()).state)).message).toBe(
      ".bardo/events.jsonl holds no events, but .bardo/state.json says 1 event happened: Bardo will not start the log over.",
    );
    put(".bardo/events.jsonl", keep);
    expect((await bardoIn(dir, "record", "Two.")).code).toBe(0);
    rmSync(at(".bardo/events.jsonl"));
    expect((await fail((await open()).state)).message).toMatch(
      /says 2 events happened/,
    );
  });
  it("lets a pending journal stand for the log", async () => {
    expect((await bardoIn(dir, "record", "One.")).code).toBe(0);
    rmSync(at(".bardo/events.jsonl"));
    put(".bardo/pending.json", "{}");
    expect(await run((await open()).state)).toMatchObject({ revision: 1 });
  });
});

describe("undo images", () => {
  it("are null when there is none", async () => {
    expect(await run((await open()).undoBlob(7))).toBeNull();
  });
});

const events = () =>
  text(".bardo/events.jsonl")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l));
/** A record event that reads the day's session first, as a command does, and adds its line. */
const recordReading = (s: Awaited<ReturnType<typeof open>>, summary: string) =>
  Effect.gen(function* () {
    const rel = sessionPath(todayOf(NOON));
    const was = (yield* s.read(rel)) ?? "";
    return plan({
      command: "record",
      summary,
      output: summary,
      changes: [{ path: rel, content: `${was}# ${summary}\n` }],
    });
  });
const recording = (s: Awaited<ReturnType<typeof open>>, summary: string) =>
  s.commit(() => recordReading(s, summary));
const commitRecord = async (summary: string, options?: StoreOptions) =>
  run(recording(await open({ now: () => NOON, ...options }), summary));

describe("a commit", () => {
  it("writes the journal first, then every step in order, and leaves no journal", async () => {
    const steps: string[] = [];
    const done: { seq: number; command: string }[] = [];
    const c = await commitRecord("A beat.", {
      fault: (step) =>
        Effect.sync(() => {
          steps.push(`${step}:${existsSync(at(".bardo/pending.json"))}`);
        }),
      onCommit: (x) => done.push(x),
    });
    expect(steps).toEqual([
      "lock-temp:false",
      "lock:false",
      "journal:true",
      "undo:true",
      "files:true",
      "index:true",
      "state:true",
      "events:true",
      "dice:true",
      "clear:false",
    ]);
    expect(done).toEqual([{ seq: 1, command: "record" }]);
    expect(c.seq).toBe(1);
    expect(existsSync(at(".bardo/pending.json"))).toBe(false);
    expect(events()).toHaveLength(1);
    expect(events()[0]).toMatchObject({
      seq: 1,
      id: "ev-1",
      ts: NOON.toISOString(),
      command: "record",
      summary: "A beat.",
      undoable: true,
      undoes: null,
      rolls: [],
    });
    // the first event of a log also names every tracked file as it stood, so undo knows them
    const files = events()[0].files as {
      path: string;
      before: string | null;
      after: string | null;
    }[];
    const mine = files.find((f) => f.path === sessionPath(todayOf(NOON)));
    expect(mine).toMatchObject({ before: null });
    expect(mine?.after).toMatch(/^[0-9a-f]{64}$/);
    const hollis = files.find((f) => f.path === "npcs/hollis.md");
    expect(hollis?.before).toBe(hollis?.after);
    expect(hollis?.before).toMatch(/^[0-9a-f]{64}$/);
    expect(files.map((f) => f.path)).toContain("bardo.json");
    expect(files.map((f) => f.path)).not.toContain("AGENTS.md");
    expect(new Set(files.map((f) => f.path)).size).toBe(files.length);
    expect(JSON.parse(text(".bardo/state.json"))).toMatchObject({
      revision: 1,
    });
    expect(text(sessionPath(todayOf(NOON)))).toBe("# A beat.\n");
    expect(JSON.parse(text(".bardo/state.json")).revision).toBe(1);
    expect(existsSync(at(undoBlobPath(1)))).toBe(true);
  });

  it("numbers events after the log's tail or the state's revision, whichever is later", async () => {
    await commitRecord("One.");
    await commitRecord("Two.");
    expect(events().map((e) => e.seq)).toEqual([1, 2]);
    const st = JSON.parse(text(".bardo/state.json"));
    put(".bardo/state.json", `${JSON.stringify({ ...st, revision: 7 })}\n`);
    expect((await commitRecord("Three.")).seq).toBe(8);
  });

  it("refuses when the last event number is used", async () => {
    await commitRecord("One.");
    const { MAX_SEQ } = await import("@bardo/core");
    const st = JSON.parse(text(".bardo/state.json"));
    put(
      ".bardo/state.json",
      `${JSON.stringify({ ...st, revision: MAX_SEQ })}\n`,
    );
    const e = await fail((await open()).commit(() => recordAt("x")));
    expect(e).toMatchObject({
      code: "BAD_CAMPAIGN",
      message: `The campaign has used its last event number (${MAX_SEQ}).`,
      hint: "The event log or .bardo/state.json was edited by hand: run bardo check.",
    });
  });

  it("keeps the last UNDO_KEEP undo images and prunes the one before", async () => {
    for (let i = 1; i <= UNDO_KEEP + 2; i++) {
      await commitRecord(`Beat ${i}.`);
      if (i === UNDO_KEEP) expect(existsSync(at(undoBlobPath(1)))).toBe(true);
    }
    expect(existsSync(at(undoBlobPath(1)))).toBe(false);
    expect(existsSync(at(undoBlobPath(2)))).toBe(false);
    expect(existsSync(at(undoBlobPath(3)))).toBe(true);
    expect(existsSync(at(undoBlobPath(UNDO_KEEP + 2)))).toBe(true);
  });

  it("writes no undo image for an event that cannot be undone", async () => {
    await run(
      (await open({ now: () => NOON })).commit(() => ({
        ...recordAt("Nope."),
        undoable: false,
      })),
    );
    expect(existsSync(at(undoBlobPath(1)))).toBe(false);
    expect(events()[0].undoable).toBe(false);
  });

  it("answers a decision that changes nothing without writing, with the state's revision", async () => {
    await commitRecord("One.");
    const before = text(".bardo/events.jsonl");
    const r = await run(
      (await open()).commit(() => ({ noop: true as const, output: "same" })),
    );
    expect(r).toEqual({ noop: true, seq: 1, output: "same", warnings: [] });
    const w = await run(
      (await open()).commit(() => ({
        noop: true as const,
        output: 1,
        warnings: [{ code: "X", message: "m" }] as never,
      })),
    );
    expect(w).toMatchObject({ noop: true, warnings: [{ code: "X" }] });
    expect(text(".bardo/events.jsonl")).toBe(before);
  });

  it("answers a refusal as the error it names, and writes nothing", async () => {
    const e = await fail(
      (await open()).commit(() => ({
        _tag: "Refusal" as const,
        code: "BAD_INPUT" as const,
        message: "No.",
        hint: "Because.",
      })),
    );
    expect(e).toMatchObject({
      code: "BAD_INPUT",
      message: "No.",
      hint: "Because.",
    });
    expect(existsSync(at(".bardo/events.jsonl"))).toBe(false);
  });

  it("accepts a decision that is an effect", async () => {
    const c = await run(
      (await open({ now: () => NOON })).commit(() =>
        Effect.succeed(recordAt("Effect.")),
      ),
    );
    expect(c.seq).toBe(1);
  });

  it("refuses a change to a file that appeared or changed since the command read it", async () => {
    const s = await open({ now: () => NOON });
    expect(await run(s.read("story/quests.md"))).not.toBeNull();
    put("story/quests.md", "changed under it\n");
    const e = await fail(s.commit(() => recordAt("x")));
    expect(e).toMatchObject({
      code: "STALE",
      message: "story/quests.md changed while the command ran.",
      hint: "Run the command again.",
    });
  });

  it("refuses when a folder it listed gained or lost a file", async () => {
    const s = await open({ now: () => NOON });
    await run(s.listMarkdown("places"));
    put("places/new.md", "x");
    expect(await fail(s.commit(() => recordAt("x")))).toMatchObject({
      code: "STALE",
      message: "The folder places/ changed while the command ran.",
    });
  });

  it("refuses when an entity file it saw changed (by hash, as no stamp has settled)", async () => {
    const s = await open({ now: () => NOON, settleMs: 0 });
    await run(s.entities);
    writeFileSync(at("npcs/hollis.md"), `${text("npcs/hollis.md")}More.\n`);
    expect(await fail(s.commit(() => recordAt("x")))).toMatchObject({
      code: "STALE",
      message: "npcs/hollis.md changed while the command ran.",
    });
  });

  it("does not refuse an entity file that is as it was seen", async () => {
    const s = await open({ now: () => NOON, settleMs: 0 });
    await run(s.entities);
    expect((await run(s.commit(() => recordAt("x")))).seq).toBe(1);
  });

  it("refuses to write over a file the command never read", async () => {
    const s = await open({ now: () => NOON });
    const other = sessionPath(todayOf(NOON));
    put(other, "someone else's notes\n");
    expect(await fail(s.commit(() => recordAt("x")))).toMatchObject({
      code: "STALE",
      message: `${other} changed while the command ran.`,
    });
    expect(text(other)).toBe("someone else's notes\n");
  });

  it("refuses an event kind that is not registered, one whose module is off, and writes nothing", async () => {
    const e = await fail(
      (await open()).commit(() =>
        plan({ command: "dance", summary: "s", output: 1 }),
      ),
    );
    expect(e).toMatchObject({
      code: "INTERNAL",
      message: "No event kind dance is registered.",
    });
    put(
      "bardo.json",
      JSON.stringify({
        bardo: 2,
        name: "x",
        party: ["wren"],
        modules: ["world"],
      }),
    );
    const off = await fail(
      (await open()).commit(() =>
        plan({
          command: "fight",
          summary: "s",
          output: 1,
          data: { action: "end" },
        }),
      ),
    );
    expect(off.code).toBe("MODULE_OFF");
    expect(off.message).toMatch(/Combat module is off/);
    put("bardo.json", "{broken");
    const bad = await fail(
      (await open()).commit(() =>
        plan({
          command: "fight",
          summary: "s",
          output: 1,
          data: { action: "end" },
        }),
      ),
    );
    expect(bad).toMatchObject({
      code: "BAD_CAMPAIGN",
      message: "bardo.json cannot be read.",
      hint: "Fix bardo.json by hand.",
    });
    expect(existsSync(at(".bardo/events.jsonl"))).toBe(false);
  });

  it("refuses a change to AGENTS.md or to an unsafe path, before the path checks", async () => {
    const s = await open();
    const agents = await fail(
      s.commit(() =>
        plan({
          command: "record",
          summary: "s",
          output: 1,
          changes: [{ path: "AGENTS.md", content: "x" }],
        }),
      ),
    );
    expect(agents.code).not.toBe("INTERNAL");
    const unsafe = await fail(
      s.commit(() =>
        plan({
          command: "record",
          summary: "s",
          output: 1,
          changes: [{ path: "../evil.md", content: "x" }],
        }),
      ),
    );
    expect(unsafe.code).toBe("INTERNAL");
  });

  it("refuses a state it could not read back, naming what to do", async () => {
    const s = await open();
    const e = await fail(
      s.commit(() =>
        plan({
          command: "record",
          summary: "s",
          output: 1,
          state: { ...defaultEngine, clock: Number.NaN },
        }),
      ),
    );
    expect(e.code).toBe("INTERNAL_STATE");
    expect(e.message).toBe(
      "The command would write a .bardo/state.json that Bardo could not read back. Nothing was changed.",
    );
    expect(existsSync(at(".bardo/events.jsonl"))).toBe(false);
  });
});

const VOID = JSON.stringify({
  v: 1,
  type: "void",
  id: "r1",
  seq: 1,
  ts: "2031-06-07T12:00:00.000Z",
});

describe("Bardo's own files", () => {
  it.skipIf(!canLink)(
    "refuses a commit while an own file is a symbolic link, even one inside the campaign",
    async () => {
      await commitRecord("One.");
      for (const rel of [
        ".bardo/events.jsonl",
        ".bardo/dice.jsonl",
        ".bardo/state.json",
      ]) {
        const real = at(`story/real-${rel.split("/")[1]}`);
        const keep = existsSync(at(rel))
          ? readFileSync(at(rel))
          : Buffer.from("");
        writeFileSync(real, keep);
        rmSync(at(rel), { force: true });
        symlinkSync(real, at(rel));
        const e = await fail((await open()).commit(() => recordAt("x")));
        expect(e, rel).toMatchObject({
          code: "BAD_FILE",
          message: `${rel} is a symbolic link; Bardo keeps its own files as real files.`,
          hint: "Replace the link with the file it points to, then run bardo check.",
        });
        const problems = await run((await open()).ownFileProblems);
        expect(problems.map((p) => p.message)).toEqual([e.message]);
        rmSync(at(rel));
        writeFileSync(at(rel), keep);
      }
      expect(await run((await open()).ownFileProblems)).toEqual([]);
    },
  );

  it("refuses a commit while an own file is a folder, naming the file", async () => {
    mkdirSync(at(".bardo/dice.jsonl"), { recursive: true });
    const e = await fail((await open()).commit(() => recordAt("x")));
    expect(e).toMatchObject({
      code: "BAD_FILE",
      message: ".bardo/dice.jsonl is not a regular file.",
      hint: "Replace it with a real file, or remove it.",
      path: ".bardo/dice.jsonl",
    });
    expect(
      (await run((await open()).ownFileProblems)).map((p) => p.path),
    ).toEqual([".bardo/dice.jsonl"]);
  });

  it.skipIf(!posix)(
    "refuses to append to a log that has another name (a hard link), but not another file",
    async () => {
      await commitRecord("One.");
      linkSync(at(".bardo/events.jsonl"), at("story/copy-of-events.md"));
      const e = await fail((await open()).commit(() => recordAt("x")));
      expect(e).toMatchObject({
        code: "BAD_FILE",
        message:
          ".bardo/events.jsonl has another name (a hard link), so Bardo will not append to it.",
        hint: "Replace it with a copy of its own (copy the file, remove the original, rename the copy).",
      });
      rmSync(at("story/copy-of-events.md"));
      // state.json is replaced, never appended to: a second name does not matter there
      linkSync(at(".bardo/state.json"), at("story/copy-of-state.md"));
      expect(await run((await open()).ownFileProblems)).toEqual([]);
    },
  );

  it.skipIf(!canLink)(
    "refuses a write through a folder that leads outside, naming it",
    async () => {
      mkdirSync(join(outside, "bardo"));
      rmSync(at(".bardo"), { recursive: true });
      symlinkSync(join(outside, "bardo"), at(".bardo"), "dir");
      const e = await fail((await open()).commit(() => recordAt("x")));
      expect(e.code).toBe("BAD_FILE");
      expect(e.message).toMatch(
        /leads outside the campaign through a symbolic link\.$/,
      );
      expect(readdirSync(join(outside, "bardo"))).toEqual([]);
    },
  );

  it("refuses a write when a file stands where a folder should be", async () => {
    writeFileSync(at("sessions"), "x");
    const s = await open({ now: () => NOON });
    const e = await fail(s.commit(() => recordAt("x")));
    expect(e).toMatchObject({
      code: "BAD_FILE",
      message: `sessions is a file, not a folder, so ${sessionPath(todayOf(NOON))} cannot be written.`,
      hint: "Move the file away, then run bardo check.",
      path: sessionPath(todayOf(NOON)),
    });
  });

  it("refuses a write where a folder stands in a file's place", async () => {
    mkdirSync(at(sessionPath(todayOf(NOON))), { recursive: true });
    const e = await fail(
      (await open({ now: () => NOON })).commit(() => recordAt("x")),
    );
    expect(e).toMatchObject({
      code: "BAD_FILE",
      message: `${sessionPath(todayOf(NOON))} is not a regular file.`,
      path: sessionPath(todayOf(NOON)),
    });
  });

  it.skipIf(!mayChmod)(
    "names the tracked folders Bardo may not write into",
    async () => {
      expect(await run((await open()).unwritableFolders)).toEqual([]);
      chmodSync(at("npcs"), 0o500);
      try {
        const out = await run((await open()).unwritableFolders);
        expect(out).toHaveLength(1);
        expect(out[0]).toMatchObject({
          code: "BAD_FILE",
          message:
            "npcs/ cannot be written: Bardo may not write there (permission denied).",
          hint: "Give it write and search (execute) permission for the user who runs Bardo: until then every command that writes there fails.",
          path: "npcs/",
        });
      } finally {
        chmodSync(at("npcs"), 0o700);
      }
      // a file where a folder goes is reported where the folder is listed, not here
      rmSync(at("things"), { recursive: true });
      writeFileSync(at("things"), "x");
      expect(await run((await open()).unwritableFolders)).toEqual([]);
    },
  );
});

const repairPlan = (_ctx: unknown, done: readonly { path: string }[]) =>
  plan({
    command: "repair",
    summary: `Repaired ${done.map((d) => d.path).join(" and ")}`,
    data: { repaired: done as never },
    undoable: false,
    output: null,
  });

describe("a damaged log", () => {
  const torn = async () => {
    await commitRecord("One.");
    await commitRecord("Two.");
    const whole = text(".bardo/events.jsonl");
    writeFileSync(at(".bardo/events.jsonl"), whole.slice(0, whole.length - 20));
    return whole;
  };

  it("refuses to write after a torn last line, naming the line and the repair", async () => {
    await torn();
    const e = await fail((await open()).commit(() => recordAt("x")));
    expect(e).toMatchObject({
      code: "BAD_CAMPAIGN",
      message:
        ".bardo/events.jsonl ends with a torn line (line 2): a command stopped while writing it. Nothing was changed.",
      hint: "Run bardo check --fix to repair it, then run the command again.",
    });
  });

  it("refuses to write after a line that does not parse in the middle, naming the line", async () => {
    await commitRecord("One.");
    await commitRecord("Two.");
    const [a, b] = text(".bardo/events.jsonl").split("\n");
    writeFileSync(at(".bardo/events.jsonl"), `${a}\nnot json\n${b}\n`);
    const e = await fail((await open()).commit(() => recordAt("x")));
    expect(e).toMatchObject({
      code: "BAD_CAMPAIGN",
      message:
        ".bardo/events.jsonl line 2 does not parse, and lines added after it would bury it. Nothing was changed.",
      hint: "Fix or remove that line by hand (keep a copy), then run bardo check.",
    });
  });

  it("names the dice log when that is the damaged one", async () => {
    await commitRecord("One.");
    put(".bardo/dice.jsonl", `garbage\n${VOID}\n`);
    const e = await fail((await open()).commit(() => recordAt("x")));
    expect(e.message).toMatch(/^\.bardo\/dice\.jsonl line 1 does not parse/);
  });

  it("logDamage reports each damaged log with the bytes, the line starts and a repair", async () => {
    await torn();
    put(".bardo/dice.jsonl", `garbage\n${VOID}\n`);
    const damage = await run((await open()).logDamage);
    expect(damage.map((d) => d.path)).toEqual([
      ".bardo/events.jsonl",
      ".bardo/dice.jsonl",
    ]);
    const ev = damage[0];
    expect(ev?.repair).toMatchObject({ ok: true, line: 2 });
    expect(ev?.starts[0]).toBe(0);
    expect(ev?.starts[1]).toBe(
      Buffer.byteLength(text(".bardo/events.jsonl").split("\n")[0] ?? "") + 1,
    );
    expect(ev?.bytes.equals(readFileSync(at(".bardo/events.jsonl")))).toBe(
      true,
    );
    expect(damage[1]?.repair).toMatchObject({ ok: false, line: 1 });
  });

  it("repairs a torn last line, keeping the damaged bytes in an archive named by the time", async () => {
    const whole = await torn();
    const stamp = NOON.toISOString().replace(/[:.]/g, "-");
    const first = whole.slice(0, whole.indexOf("\n") + 1);
    const tornText = readFileSync(at(".bardo/events.jsonl"), "utf8");
    const s = await open({ now: () => NOON });
    const r = await run(s.commitRepairing(repairPlan));
    expect(r.repaired).toEqual([
      {
        path: ".bardo/events.jsonl",
        line: 2,
        archive: `.bardo/damaged/${stamp}-events.jsonl`,
      },
    ]);
    expect(text(`.bardo/damaged/${stamp}-events.jsonl`)).toBe(
      tornText.slice(first.length),
    );
    // the log is the line before it, then the event that records the repair
    const lines = text(".bardo/events.jsonl").split("\n");
    expect(`${lines[0]}\n`).toBe(first);
    expect(JSON.parse(lines[1] ?? "")).toMatchObject({
      command: "repair",
      seq: 3,
    });
    expect(r.committed.seq).toBe(3);
    expect(await run((await open()).logDamage)).toEqual([]);
    // a second repair at the same instant takes the next name
    writeFileSync(
      at(".bardo/events.jsonl"),
      text(".bardo/events.jsonl").slice(0, -15),
    );
    const again = await run(
      (await open({ now: () => NOON })).commitRepairing(repairPlan),
    );
    expect(again.repaired[0]?.archive).toBe(
      `.bardo/damaged/${stamp}-2-events.jsonl`,
    );
  });

  it("repairs a log cut in the middle of a character without touching other bytes", async () => {
    await commitRecord("One.");
    await commitRecord("Caf\u00e9 \u00e9\u00e9\u00e9 and more.");
    const bytes = readFileSync(at(".bardo/events.jsonl"));
    const at2 = bytes.lastIndexOf(Buffer.from("\u00e9"));
    // cut after the first byte of a two-byte character, 8 bytes before the end
    writeFileSync(at(".bardo/events.jsonl"), bytes.subarray(0, at2 + 1));
    const s = await open({ now: () => NOON });
    const d = await run(s.logDamage);
    expect(d[0]?.repair).toMatchObject({ ok: true, line: 2 });
    const r = await run(s.commitRepairing(repairPlan));
    expect(r.repaired).toHaveLength(1);
    expect(
      readFileSync(at(r.repaired[0]?.archive ?? "")).equals(
        bytes.subarray(bytes.indexOf(0x0a) + 1, at2 + 1),
      ),
    ).toBe(true);
  });

  it("repairs the dice log as well, one archive per log", async () => {
    await commitRecord("One.");
    const roll = JSON.stringify({
      v: 1,
      type: "void",
      id: "r1",
      seq: 1,
      ts: NOON.toISOString(),
    });
    put(".bardo/dice.jsonl", `${roll}\n${roll.slice(0, 30)}`);
    put(
      ".bardo/events.jsonl",
      text(".bardo/events.jsonl") + text(".bardo/events.jsonl").slice(0, 10),
    );
    const stamp = NOON.toISOString().replace(/[:.]/g, "-");
    const r = await run(
      (await open({ now: () => NOON })).commitRepairing(repairPlan),
    );
    expect(r.repaired.map((x) => [x.path, x.line, x.archive])).toEqual([
      [".bardo/events.jsonl", 2, `.bardo/damaged/${stamp}-events.jsonl`],
      [".bardo/dice.jsonl", 2, `.bardo/damaged/${stamp}-dice.jsonl`],
    ]);
    expect(text(`.bardo/damaged/${stamp}-dice.jsonl`)).toBe(roll.slice(0, 30));
    expect(text(".bardo/dice.jsonl")).toBe(`${roll}\n`);
  });

  it("repairs nothing when a line in the middle does not parse, and changes nothing", async () => {
    await commitRecord("One.");
    await commitRecord("Two.");
    const [a, b] = text(".bardo/events.jsonl").split("\n");
    writeFileSync(at(".bardo/events.jsonl"), `${a}\nnot json\n${b}\n`);
    const before = text(".bardo/events.jsonl");
    const e = await fail((await open()).commitRepairing(repairPlan));
    expect(e.code).toBe("CANNOT_REPAIR");
    expect(e.message).toMatch(
      /^\.bardo\/events\.jsonl line 2: .+\. Nothing was changed\.$/,
    );
    expect(e.hint).toBe(
      "Fix or remove that line by hand (keep a copy), then run bardo check.",
    );
    expect(text(".bardo/events.jsonl")).toBe(before);
    expect(existsSync(at(".bardo/damaged"))).toBe(false);
  });
});

describe("the campaign secret", () => {
  const noSecret = () =>
    put(
      ".bardo/state.json",
      `${JSON.stringify({ bardo: 1, revision: 0, clock: 0 })}\n`,
    );
  const withSecret = (ctx: { secret?: () => string }) => {
    const first = secretOf(ctx);
    expect(secretOf(ctx)).toBe(first);
    return recordAt("Secret.");
  };

  it("is made once, 16 random bytes as hex, kept in state.json by every later commit", async () => {
    noSecret();
    let made = "";
    await run(
      (await open({ now: () => NOON })).commit((ctx) => {
        made = secretOf(ctx);
        return withSecret(ctx);
      }),
    );
    expect(made).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.parse(text(".bardo/state.json")).secret).toBe(made);
    await commitRecord("Later.");
    expect(JSON.parse(text(".bardo/state.json")).secret).toBe(made);
    let again = "";
    await run(
      (await open()).commit((ctx) => {
        again = secretOf(ctx);
        return { noop: true as const, output: null };
      }),
    );
    expect(again).toBe(made);
  });

  it("is not made by a command that never asks for it", async () => {
    noSecret();
    await commitRecord("No secret.");
    expect(JSON.parse(text(".bardo/state.json"))).not.toHaveProperty("secret");
  });

  it("two campaigns make two secrets", async () => {
    const made: string[] = [];
    for (let i = 0; i < 2; i++) {
      noSecret();
      rmSync(at(".bardo/events.jsonl"), { force: true });
      rmSync(at("sessions"), { recursive: true, force: true });
      await run(
        (await open({ now: () => NOON })).commit((ctx) => {
          made.push(secretOf(ctx));
          return recordAt("x");
        }),
      );
    }
    expect(made[0]).not.toBe(made[1]);
  });

  it("refuses to go on when the state's secret is not one and a command asks for it, writing nothing", async () => {
    put(
      ".bardo/state.json",
      `${JSON.stringify({ bardo: 1, revision: 0, clock: 0, secret: "short" })}\n`,
    );
    const e = await fail(
      (await open()).commit((ctx) => {
        expect(secretOf(ctx)).toBe("");
        return recordAt("x");
      }),
    );
    expect(e).toMatchObject({
      code: "BAD_CAMPAIGN",
      message:
        'The "secret" key of .bardo/state.json does not hold a campaign secret (16 to 64 bytes as hex).',
    });
    expect(e.hint).toMatch(
      /^Put \.bardo\/state\.json back from a backup or version control \(git\), or remove the "secret" key/,
    );
    expect(existsSync(at(".bardo/events.jsonl"))).toBe(false);
    // a command that does not ask for it goes on
    expect(
      (await run((await open({ now: () => NOON })).commit(() => recordAt("y"))))
        .seq,
    ).toBe(1);
  });
});

describe("commitProbed", () => {
  it("decides from the real context before it takes the lock, and commits a plan", async () => {
    await commitRecord("One.");
    st60();
    const seen: { seq: number; minute: number }[] = [];
    const s = await open({ now: () => NOON });
    const c = await run(
      s.commitProbed((ctx) => {
        seen.push({ seq: ctx.seq, minute: ctx.minute });
        return recordReading(s, "Two.");
      }),
    );
    expect(seen[0]).toEqual({ seq: 2, minute: 0 });
    expect("seq" in c && c.seq).toBe(2);
  });

  it("answers a noop with the state's revision", async () => {
    await commitRecord("One.");
    const r = await run(
      (await open()).commitProbed(() => ({ noop: true as const, output: "o" })),
    );
    expect(r).toEqual({ noop: true, seq: 1, output: "o", warnings: [] });
    const w = await run(
      (await open()).commitProbed(() => ({
        noop: true as const,
        output: 1,
        warnings: [{ code: "W" }] as never,
      })),
    );
    expect(w).toMatchObject({ warnings: [{ code: "W" }] });
  });

  it("answers a refusal as the error", async () => {
    const e = await fail(
      (await open()).commitProbed(() => ({
        _tag: "Refusal" as const,
        code: "BAD_INPUT" as const,
        message: "No.",
        hint: null,
      })),
    );
    expect(e).toMatchObject({ code: "BAD_INPUT", message: "No." });
  });

  it("decides from a first-event context when the state cannot be read, and refuses a noop's seq", async () => {
    put(".bardo/state.json", "garbage");
    const seen: { seq: number; minute: number }[] = [];
    const e = await fail(
      (await open()).commitProbed((ctx) => {
        seen.push({ seq: ctx.seq, minute: ctx.minute });
        return { noop: true as const, output: 1 };
      }),
    );
    expect(seen).toEqual([{ seq: 1, minute: 0 }]);
    expect(e.code).toBe("BAD_CAMPAIGN");
  });
});

const st60 = () => {
  const st = JSON.parse(text(".bardo/state.json"));
  expect(st.revision).toBe(1);
};

const STEPS = [
  "journal",
  "undo",
  "files",
  "index",
  "state",
  "events",
  "dice",
  "clear",
] as const;
const dieAt = (target: string) => (step: string) =>
  step === target ? Effect.die(new Error(`stopped at ${step}`)) : Effect.void;

describe("a commit that stops part-way", () => {
  for (const stop of STEPS) {
    it(`finishes after a stop at ${stop}: the next command completes it, with its own event after`, async () => {
      const crashed = await Effect.runPromise(
        Effect.exit(
          recording(
            await open({ now: () => NOON, fault: dieAt(stop) }),
            "First.",
          ),
        ).pipe(Effect.provide(NodeServices.layer)),
      );
      expect(crashed._tag).toBe("Failure");
      expect(existsSync(at(".bardo/pending.json"))).toBe(stop !== "clear");
      const c = await commitRecord("Second.");
      expect(c.seq).toBe(2);
      expect(existsSync(at(".bardo/pending.json"))).toBe(false);
      expect(events().map((e) => [e.seq, e.summary])).toEqual([
        [1, "First."],
        [2, "Second."],
      ]);
      expect(JSON.parse(text(".bardo/state.json")).revision).toBe(2);
      expect(text(sessionPath(todayOf(NOON)))).toBe("# First.\n# Second.\n");
      expect(existsSync(at(undoBlobPath(1)))).toBe(true);
      expect(existsSync(at(undoBlobPath(2)))).toBe(true);
    });
  }

  it("puts back the whole event line over a torn one a stop left, and a newline after one with none", async () => {
    await commitRecord("One.");
    const crashed = await Effect.runPromise(
      Effect.exit(
        recording(
          await open({ now: () => NOON, fault: dieAt("state") }),
          "Two.",
        ),
      ).pipe(Effect.provide(NodeServices.layer)),
    );
    expect(crashed._tag).toBe("Failure");
    const journal = JSON.parse(text(".bardo/pending.json"));
    const whole = text(".bardo/events.jsonl");
    // a torn start of the journal's own line is cut off and written again whole
    writeFileSync(
      at(".bardo/events.jsonl"),
      `${whole}${journal.event.slice(0, 25)}`,
    );
    await run((await open()).recover);
    expect(text(".bardo/events.jsonl")).toBe(`${whole}${journal.event}\n`);
    expect(existsSync(at(".bardo/pending.json"))).toBe(false);
  });

  it("starts the journal's line on a line of its own after a log that lacks its last newline", async () => {
    await commitRecord("One.");
    await Effect.runPromise(
      Effect.exit(
        recording(
          await open({ now: () => NOON, fault: dieAt("state") }),
          "Two.",
        ),
      ).pipe(Effect.provide(NodeServices.layer)),
    );
    const journal = JSON.parse(text(".bardo/pending.json"));
    const whole = text(".bardo/events.jsonl");
    writeFileSync(at(".bardo/events.jsonl"), whole.slice(0, -1));
    await run((await open()).recover);
    expect(text(".bardo/events.jsonl")).toBe(`${whole}${journal.event}\n`);
  });

  it("refuses to finish when what a stop left in the log is no start of the journal's line", async () => {
    await commitRecord("One.");
    await Effect.runPromise(
      Effect.exit(
        recording(
          await open({ now: () => NOON, fault: dieAt("state") }),
          "Two.",
        ),
      ).pipe(Effect.provide(NodeServices.layer)),
    );
    const whole = text(".bardo/events.jsonl");
    writeFileSync(at(".bardo/events.jsonl"), `${whole}{"v":1,"nonsense`);
    const e = await fail((await open()).commit(() => recordAt("x")));
    expect(e.code).toBe("BAD_CAMPAIGN");
    expect(e.message).toMatch(/^\.bardo\/events\.jsonl ends with a torn line/);
  });
});

describe("the upgrade of a format-1 campaign", () => {
  beforeEach(() => {
    cleanup(join(dir, ".."));
    dir = copyShippedExample();
    made.push(join(dir, ".."));
  });
  it("is its own event before the command's, and names its steps upgrade-<step>", async () => {
    const steps: string[] = [];
    const c = await run(
      (
        await open({
          now: () => NOON,
          fault: (st) => Effect.sync(() => void steps.push(st)),
        })
      ).commit(() => recordAt("After.")),
    );
    expect(c.seq).toBe(2);
    expect(events().map((e) => [e.seq, e.command])).toEqual([
      [1, "upgrade"],
      [2, "record"],
    ]);
    expect(steps).toEqual([
      "lock-temp",
      "lock",
      ...[
        "journal",
        "undo",
        "files",
        "index",
        "state",
        "events",
        "dice",
        "clear",
      ].map((x) => `upgrade-${x}`),
      ...[
        "journal",
        "undo",
        "files",
        "index",
        "state",
        "events",
        "dice",
        "clear",
      ],
    ]);
    expect(JSON.parse(text("bardo.json")).bardo).toBe(2);
  });
  it("is what check --fix's upgrade makes, once, and then answers that nothing is left", async () => {
    const first = await run((await open({ now: () => NOON })).upgrade);
    expect("seq" in first && first.seq).toBe(1);
    expect("noop" in first).toBe(false);
    const again = await run((await open({ now: () => NOON })).upgrade);
    expect(again).toMatchObject({ noop: true, seq: 1, output: null });
  });
  it("never comes before the command that takes it back: a noop leaves the campaign at format 1", async () => {
    const r = await run(
      (await open()).commit(() => ({ noop: true as const, output: 1 })),
    );
    expect(r).toMatchObject({ noop: true });
    expect(JSON.parse(text("bardo.json")).bardo).toBe(1);
    expect(existsSync(at(".bardo/events.jsonl"))).toBe(false);
  });
  it("decides again at the next number, from the upgraded files, and a noop or refusal then writes no second event", async () => {
    let calls = 0;
    const seqs: number[] = [];
    const r = await run(
      (await open({ now: () => NOON })).commit((ctx) => {
        calls++;
        seqs.push(ctx.seq);
        return calls === 1
          ? recordAt("x")
          : { noop: true as const, output: "late" };
      }),
    );
    expect(seqs).toEqual([1, 2]);
    expect(r).toMatchObject({ noop: true, seq: 1, output: "late" });
    expect(events().map((e) => e.command)).toEqual(["upgrade"]);
    cleanup(join(dir, ".."));
    dir = copyShippedExample();
    made.push(join(dir, ".."));
    calls = 0;
    const refused = await fail(
      (await open()).commit(() => {
        calls++;
        return calls === 1
          ? recordAt("x")
          : {
              _tag: "Refusal" as const,
              code: "BAD_INPUT" as const,
              message: "Second thoughts.",
              hint: null,
            };
      }),
    );
    expect(refused.message).toBe("Second thoughts.");
  });
});

describe("commitWitnessed's session log", () => {
  const today = todayOf(NOON);
  const witnessed = async (opts?: { events?: boolean }) => {
    const seen: { session: string | null; events: number; today: string }[] =
      [];
    const c = await run(
      (await open({ now: () => NOON })).commitWitnessed((w) => {
        seen.push({
          session: w.session,
          events: w.events.length,
          today: w.ctx.today,
        });
        return plan({
          command: "record",
          summary: "w",
          output: null,
          changes: [{ path: sessionPath(today), content: "# w\n" }],
        });
      }, opts),
    );
    return { c, seen };
  };

  it("goes on in today's file while it is small, and gives the decision its text", async () => {
    put(sessionPath(today), "# earlier\n");
    const { seen } = await fail_or(witnessed());
    expect(seen).toEqual([{ session: "# earlier\n", events: 0, today }]);
  });

  it("starts the next part once today's file is full, and writes the plan's session change there", async () => {
    put(sessionPath(today), "x".repeat(1024 * 1024));
    const { seen } = await fail_or(witnessed());
    expect(seen[0]?.session).toBeNull();
    expect(text(sessionPartPath(today, 2))).toBe("# w\n");
    expect(text(sessionPath(today))).toBe("x".repeat(1024 * 1024));
  });

  it("stays on the file one byte under the limit", async () => {
    put(sessionPath(today), "x".repeat(1024 * 1024 - 1));
    const { seen } = await fail_or(witnessed());
    expect(seen[0]?.session).toBe("x".repeat(1024 * 1024 - 1));
  });

  it("goes on in the latest part it finds for today, and ignores other days and other names", async () => {
    put(sessionPath(today), "x".repeat(1024 * 1024));
    put(sessionPartPath(today, 2), "# part two\n");
    put("sessions/2031-06-08-5.md", "other day");
    put(`sessions/${today}-x.md`, "other name");
    put(`sessions/${today}-3.txt`, "other kind");
    const { seen } = await fail_or(witnessed());
    expect(seen[0]?.session).toBe("# part two\n");
    expect(text(sessionPartPath(today, 2))).toBe("# w\n");
    expect(existsSync(at(sessionPartPath(today, 3)))).toBe(false);
  });

  it("moves on from a full latest part to the next", async () => {
    put(sessionPath(today), "x".repeat(1024 * 1024));
    put(sessionPartPath(today, 2), "y".repeat(1024 * 1024));
    const s = await open({ now: () => NOON });
    await run(
      s.commitWitnessed(() =>
        plan({
          command: "record",
          summary: "w",
          output: null,
          changes: [{ path: sessionPath(today), content: "# w\n" }],
        }),
      ),
    );
    expect(text(sessionPartPath(today, 3))).toBe("# w\n");
  });

  it("gives the decision the event log only when it asks", async () => {
    await commitRecord("One.");
    rmSync(at("sessions"), { recursive: true });
    const without = await fail_or(witnessed());
    expect(without.seen[0]?.events).toBe(0);
    rmSync(at("sessions"), { recursive: true });
    const withIt = await fail_or(witnessed({ events: true }));
    expect(withIt.seen[0]?.events).toBe(2);
  });
});
const fail_or = async <T>(p: Promise<T>) => p;

describe("clearGuards", () => {
  const deadPid = () => {
    return deadPidNow();
  };
  const guard = (name: string, pid: number) =>
    put(
      `.bardo/${name}`,
      JSON.stringify({
        pid,
        host: hostname(),
        ns: PID_NS,
        start: null,
        ts: NOON.getTime(),
        token: "t",
      }),
    );

  it("clears the steal guards whose holder is gone, in name order, and no other file", async () => {
    const pid = deadPid();
    guard("lock.steal-bbbbbbbbbbbbbbbb", pid);
    guard("lock.steal-aaaaaaaaaaaaaaaa", pid);
    guard("lock.steal-ZZZZZZZZZZZZZZZZ", pid);
    guard("lock.steal-aaaaaaaaaaaaaaa", pid);
    guard("lock.steal-aaaaaaaaaaaaaaaaa", pid);
    guard("xlock.steal-cccccccccccccccc", pid);
    guard("lock.steal-cccccccccccccccc.tmp", pid);
    const done = await run((await open()).clearGuards);
    expect(done).toEqual([
      ".bardo/lock.steal-aaaaaaaaaaaaaaaa",
      ".bardo/lock.steal-bbbbbbbbbbbbbbbb",
    ]);
    expect(readdirSync(at(".bardo")).sort()).toEqual([
      "lock.steal-ZZZZZZZZZZZZZZZZ",
      "lock.steal-aaaaaaaaaaaaaaa",
      "lock.steal-aaaaaaaaaaaaaaaaa",
      "lock.steal-cccccccccccccccc.tmp",
      "state.json",
      "xlock.steal-cccccccccccccccc",
    ]);
  });

  it("leaves a guard whose holder still lives, and answers nothing when there is none", async () => {
    expect(await run((await open()).clearGuards)).toEqual([]);
    expect(existsSync(at(".bardo/lock"))).toBe(false);
    put(
      ".bardo/lock.steal-aaaaaaaaaaaaaaaa",
      JSON.stringify({
        pid: process.pid,
        host: hostname(),
        ns: PID_NS,
        ts: NOON.getTime(),
        token: "t",
      }),
    );
    expect(await run((await open()).clearGuards)).toEqual([]);
    expect(existsSync(at(".bardo/lock.steal-aaaaaaaaaaaaaaaa"))).toBe(true);
  });
});

describe("the lock", () => {
  it("makes a commit wait for a live holder, then refuse, leaving the holder's lock", async () => {
    const held = JSON.stringify({
      pid: process.pid,
      host: hostname(),
      ns: PID_NS,
      start: startOf(process.pid),
      ts: NOON.getTime(),
      token: "other",
    });
    put(".bardo/lock", held);
    const e = await fail(
      (await open({ lockWaitMs: 150 })).commit(() => recordAt("x")),
    );
    expect(e.code).toBe("LOCK_TIMEOUT");
    expect(text(".bardo/lock")).toBe(held);
    expect(existsSync(at(".bardo/events.jsonl"))).toBe(false);
    expect(readdirSync(at(".bardo")).filter((n) => n.endsWith(".tmp"))).toEqual(
      [],
    );
  });

  it("is released after a commit, a refusal and a failure, so the next command gets it", async () => {
    await commitRecord("One.");
    expect(existsSync(at(".bardo/lock"))).toBe(false);
    await fail(
      (await open()).commit(() => ({
        _tag: "Refusal" as const,
        code: "BAD_INPUT" as const,
        message: "No.",
        hint: null,
      })),
    );
    expect(existsSync(at(".bardo/lock"))).toBe(false);
    await Effect.runPromise(
      Effect.exit(
        (await open({ fault: dieAt("files") })).commit(() => recordAt("x")),
      ).pipe(Effect.provide(NodeServices.layer)),
    );
    expect(existsSync(at(".bardo/lock"))).toBe(false);
  });

  it("takes the lock from a holder that is gone, and lets a locked read wait its turn", async () => {
    const gone = deadPidNow();
    put(
      ".bardo/lock",
      JSON.stringify({
        pid: gone,
        host: hostname(),
        ns: PID_NS,
        start: null,
        ts: NOON.getTime(),
        token: "gone",
      }),
    );
    const inside = await run(
      (await open()).locked(Effect.sync(() => existsSync(at(".bardo/lock")))),
    );
    expect(inside).toBe(true);
    expect(existsSync(at(".bardo/lock"))).toBe(false);
    const warned: string[] = [];
    expect(
      (await commitRecord("After.", { warn: (w) => warned.push(w.code) })).seq,
    ).toBe(1);
    expect(warned).toEqual([]);
  });
});

describe("what a commit records", () => {
  const base: RollDraft = {
    id: "r1",
    expr: "2d6",
    who: "wren",
    reason: "Look",
    check: null,
    terms: [
      { kind: "dice", count: 2, sides: 6, faces: [3, 4], sign: 1 },
    ] as never,
    total: 7,
  };
  const optional: Partial<RollDraft>[] = [
    { band: "hit" },
    { band: null },
    { secretStat: true },
    { secretStat: false },
    { naturalBand: "top" },
    { gm: true },
    { table: "omens" },
    { entry: "A crow." },
    { effect: "hit: target hp -1d8" },
    { mod: 0 },
    { mod: 2 },
    { modReason: "high ground" },
    { label: "The bridge" },
    { seeded: true },
  ];

  it("writes each roll's own optional fields and no others, then the voids, to the dice log", async () => {
    const rolls = optional.map((o, i) => ({ ...base, ...o, id: `r${i + 1}` }));
    const plain = { ...base, id: "plain" };
    await run(
      (await open({ now: () => NOON })).commit(() => ({
        ...recordAt("Rolls."),
        rolls: [plain, ...rolls],
        voids: ["old-1", "old-2"],
      })),
    );
    const lines = text(".bardo/dice.jsonl")
      .split("\n")
      .filter((l) => l !== "")
      .map((l) => JSON.parse(l));
    const common = {
      v: 1,
      type: "roll",
      seq: 1,
      ts: NOON.toISOString(),
      minute: 0,
    };
    expect(lines[0]).toEqual({ ...common, ...plain });
    optional.forEach((o, i) => {
      expect(lines[i + 1], JSON.stringify(o)).toEqual({
        ...common,
        ...base,
        ...o,
        id: `r${i + 1}`,
      });
    });
    expect(lines.slice(-2)).toEqual([
      { v: 1, type: "void", id: "old-1", seq: 1, ts: NOON.toISOString() },
      { v: 1, type: "void", id: "old-2", seq: 1, ts: NOON.toISOString() },
    ]);
    expect(events()[0].rolls).toEqual(["plain", ...rolls.map((r) => r.id)]);
  });

  it("records the event's data, the state's hashes and, with a new state, writes it with the undo image of the old", async () => {
    const before = engineHash(defaultEngine);
    const next = { ...defaultEngine, clock: 45 };
    await run(
      (await open({ now: () => NOON })).commit(() => ({
        ...recordAt("Time."),
        data: { why: "test" },
        state: next,
      })),
    );
    const ev = events()[0];
    expect(ev.data).toEqual({ why: "test" });
    expect(ev.state).toEqual({ before, after: engineHash(next) });
    expect(ev.minute).toBe(0);
    expect(JSON.parse(text(".bardo/state.json"))).toMatchObject({
      revision: 1,
      clock: 45,
      secret: expect.any(String),
    });
    const blob = JSON.parse(text(undoBlobPath(1)));
    expect(blob).toMatchObject({
      v: 1,
      seq: 1,
      state: { after: engineHash(next) },
    });
    expect(blob.state.before).toMatchObject({ clock: 0 });
    // a plan with no state keeps the engine and only moves the revision
    await commitRecord("Again.");
    expect(JSON.parse(text(".bardo/state.json"))).toMatchObject({
      revision: 2,
      clock: 45,
    });
    expect(JSON.parse(text(undoBlobPath(2))).state).toBeUndefined();
    expect(events()[1].state).toEqual({
      before: engineHash(next),
      after: engineHash(next),
    });
    expect(events()[1].minute).toBe(45);
  });

  it("records what each file was before and after, and restores them in the undo image", async () => {
    await commitRecord("One.");
    const first = text(sessionPath(todayOf(NOON)));
    await commitRecord("Two.");
    const [, two] = events();
    expect(two.files).toHaveLength(1);
    expect(two.files[0].before).toBe(sha256Hex(first));
    expect(two.files[0].after).toBe(
      sha256Hex(text(sessionPath(todayOf(NOON)))),
    );
    expect(JSON.parse(text(undoBlobPath(2))).files).toEqual([
      {
        path: sessionPath(todayOf(NOON)),
        before: first,
        after: two.files[0].after,
      },
    ]);
  });

  it("keeps the sights of the world it was decided in on the event, and the index with it", async () => {
    await commitRecord("Seen.");
    expect(events()[0].sights).toEqual({ of: ["wren", "tamsin"], by: {} });
    expect(readdirSync(at(".bardo/index")).sort()).toEqual([
      "12.json",
      "15.json",
      "16.json",
      "1b.json",
      "21.json",
      "30.json",
      "33.json",
      "37.json",
      "3f.json",
    ]);
    // a bardo.json that does not parse: nothing can be perceived, so no sights and no index write
    rmSync(at(".bardo/index"), { recursive: true });
    put("bardo.json", "{broken");
    expect((await commitRecord("Blind.")).seq).toBe(2);
    expect(events()[1]).not.toHaveProperty("sights");
    expect(existsSync(at(".bardo/index"))).toBe(false);
  });
});

const NEW_NPC = (id: string, name = "Miller") =>
  `---\nbardo: npc\nid: ${id}\nname: "${name}"\nat: square\n---\n\nFlour.\n`;
const addPlan = (
  changes: { path: string; content: string }[],
  extra: Partial<Plan> = {},
) => plan({ command: "add", summary: "add", output: null, changes, ...extra });

/** Every entry of the entity index on disk, as a later command would read it. */
const indexOnDisk = () => {
  const out = new Map<string, IndexEntry>();
  const bad: number[] = [];
  for (let n = 0; n < INDEX_SHARDS; n++) {
    const rel = shardPath(n);
    if (!existsSync(at(rel))) continue;
    const entries = parseShard(text(rel), n, sha256Hex, `bardo ${pkg.version}`);
    if (entries === null) bad.push(n);
    else for (const e of entries) out.set(e.path, e);
  }
  return { entries: out, bad };
};

describe("the entity index a commit writes", () => {
  it("holds every entity file with its hash and header, none with a stamp the command could not trust", async () => {
    const s = await open({ now: () => NOON });
    await run(
      s.commit(() =>
        addPlan([{ path: "npcs/miller.md", content: NEW_NPC("miller") }]),
      ),
    );
    const { entries, bad } = indexOnDisk();
    expect(bad).toEqual([]);
    expect([...entries.keys()].sort()).toEqual(
      readdirSync(at("npcs"))
        .map((n) => `npcs/${n}`)
        .concat(
          readdirSync(at("characters")).map((n) => `characters/${n}`),
          readdirSync(at("places")).map((n) => `places/${n}`),
          readdirSync(at("things")).map((n) => `things/${n}`),
        )
        .sort(),
    );
    const miller = entries.get("npcs/miller.md");
    expect(miller?.hash).toBe(sha256Hex(NEW_NPC("miller")));
    expect(miller?.stamp).toBeNull();
    expect(miller?.header).toMatchObject({
      id: "miller",
      kind: "npc",
      name: "Miller",
      at: "square",
    });
    for (const [rel, e] of entries) {
      expect(e.hash, rel).toBe(sha256Hex(text(rel)));
      expect(e.header?.id, rel).toBe(rel.split("/")[1]?.replace(/\.md$/, ""));
    }
  });

  it("keeps the stamp of a file that has settled, and never gives the file it writes one", async () => {
    const s = await open({ now: () => NOON, settleMs: 0 });
    await run(
      s.commit(() =>
        addPlan([{ path: "npcs/miller.md", content: NEW_NPC("miller") }]),
      ),
    );
    const { entries } = indexOnDisk();
    expect(entries.get("npcs/miller.md")?.stamp).toBeNull();
    const hollis = entries.get("npcs/hollis.md");
    expect(hollis?.stamp).toMatchObject({
      size: expect.any(Number),
      mtime: expect.stringMatching(/^\d+$/),
      ctime: expect.stringMatching(/^\d+$/),
      ino: expect.stringMatching(/^\d+$/),
    });
  });

  it("drops the entry of a file a plan removes, and parses a rewritten file again", async () => {
    await run(
      (await open({ now: () => NOON })).commit(() =>
        addPlan([{ path: "npcs/miller.md", content: NEW_NPC("miller") }]),
      ),
    );
    const s = await open({ now: () => NOON });
    await run(s.entities);
    await run(
      s.commit(() =>
        addPlan([
          { path: "npcs/miller.md", content: NEW_NPC("miller", "Miller II") },
          { path: "npcs/hollis.md", remove: true } as never,
        ]),
      ),
    );
    const { entries } = indexOnDisk();
    expect(entries.has("npcs/hollis.md")).toBe(false);
    expect(entries.get("npcs/miller.md")?.header?.name).toBe("Miller II");
    expect(existsSync(at("npcs/hollis.md"))).toBe(false);
  });

  it("writes a shard again only when its entries changed", async () => {
    // a file's stamp is trusted once it has stood unchanged for the settle time: a day, so that
    // no slow runner reaches it between the two commits
    const never = { settleMs: 86_400_000 };
    await run(
      (await open({ now: () => NOON, ...never })).commit(() =>
        addPlan([{ path: "npcs/miller.md", content: NEW_NPC("miller") }]),
      ),
    );
    const before = new Map<string, string>();
    for (let n = 0; n < INDEX_SHARDS; n++)
      if (existsSync(at(shardPath(n))))
        before.set(shardPath(n), text(shardPath(n)));
    const stamps = new Map(
      [...before.keys()].map((k) => [k, readFileSync(at(k)).length]),
    );
    await commitRecord("Unrelated.", never);
    for (const [k, v] of before) expect(text(k), k).toBe(v);
    expect(stamps.size).toBe(before.size);
  });

  it("indexes a file of factions/ for what it is: a faction's header, none for another file", async () => {
    put(
      "factions/guild.md",
      '---\nbardo: faction\nid: guild\nname: "Guild"\n---\n\nTrade.\n',
    );
    put("factions/notes.md", "no header here\n");
    const s = await open({ now: () => NOON });
    await run(s.entities);
    await run(
      s.commit(() =>
        addPlan([
          {
            path: "factions/second.md",
            content:
              '---\nbardo: faction\nid: second\nname: "Second"\n---\n\nMore.\n',
          },
        ]),
      ),
    );
    const { entries } = indexOnDisk();
    expect(entries.get("factions/second.md")?.header).toMatchObject({
      kind: "faction",
      id: "second",
    });
    expect(entries.get("factions/guild.md")?.header).toMatchObject({
      kind: "faction",
      id: "guild",
    });
    expect(entries.get("factions/notes.md")?.header).toBeNull();
    expect(entries.get("factions/notes.md")?.hash).toBe(
      sha256Hex("no header here\n"),
    );
  });

  it("records the protection of each hidden entity it writes, over, adopts or finds in a first event", async () => {
    // the first event names every tracked file: the pilgrim's names and secret are protected
    await commitRecord("First.");
    const [first] = events();
    expect(first.protect).toEqual([
      expect.objectContaining({
        id: "hooded-pilgrim",
        shownAs: "a hooded pilgrim",
        secrets: ["the cellar key"],
      }),
    ]);
    // a later event that writes the file protects what it was and what it becomes, once each
    const s = await open({ now: () => NOON });
    await run(s.entities);
    const pilgrim = text("npcs/hooded-pilgrim.md");
    await run(
      s.commit(() =>
        addPlan([
          {
            path: "npcs/hooded-pilgrim.md",
            content: pilgrim.replace("the cellar key", "the attic key"),
          },
        ]),
      ),
    );
    const second = events()[1];
    expect(
      second.protect.map((p: { secrets: string[] }) => p.secrets[0]).sort(),
    ).toEqual(["the attic key", "the cellar key"]);
    // an event that touches no entity records no protection
    await commitRecord("Plain.");
    expect(events()[2]).not.toHaveProperty("protect");
  });

  it("names an adopted file in the event with its hash for before and after, and protects what it holds", async () => {
    await commitRecord("First.");
    const hash = sha256Hex(text("npcs/hooded-pilgrim.md"));
    const s = await open({ now: () => NOON });
    await run(
      s.commit(() =>
        recordReading(s, "Adopt.").pipe(
          Effect.map((p) => ({
            ...p,
            adopt: [{ path: "npcs/hooded-pilgrim.md", hash }],
          })),
        ),
      ),
    );
    const last = events().at(-1);
    expect(last.files).toContainEqual({
      path: "npcs/hooded-pilgrim.md",
      before: hash,
      after: hash,
    });
    expect(last.protect).toHaveLength(1);
  });
});

describe("AGENTS.md after a commit", () => {
  const guidePlan = (data: Record<string, unknown>) =>
    plan({
      command: "guide",
      summary: "guide",
      output: null,
      data: { action: "write", ...data },
    });
  const moduleOn = (force?: boolean) =>
    plan({
      command: "module",
      summary: "module",
      output: null,
      data: { action: "on", ...(force === undefined ? {} : { force }) },
      changes: [
        {
          path: "bardo.json",
          content: `${JSON.stringify({ ...JSON.parse(text("bardo.json")), modules: ["world", "calendar", "combat", "economy"] }, null, 2)}\n`,
        },
      ],
    });
  const readConfig = async (s: Awaited<ReturnType<typeof open>>) => {
    await run(s.read("bardo.json"));
  };

  it("is written by bardo guide --write whatever it says, and reported", async () => {
    rmSync(at("AGENTS.md"));
    const c = await run(
      (await open({ now: () => NOON })).commit(() => guidePlan({})),
    );
    expect(c).toMatchObject({ guide: { kept: null, notesKept: false } });
    expect(text("AGENTS.md")).toContain("Bardo");
    expect(c.plan.warnings).toEqual([]);
  });

  it("leaves a hand-edited file as it is and warns, unless forced, which keeps a copy and the notes", async () => {
    put("AGENTS.md", "# my own words\n\n## Your notes\n\nkeep me\n");
    const warned = await run(
      (await open({ now: () => NOON })).commit(() => guidePlan({})),
    );
    expect(warned).not.toHaveProperty("guide");
    expect(warned.plan.warnings.map((w) => w.code)).toEqual(["GUIDE_EDITED"]);
    expect(text("AGENTS.md")).toBe(
      "# my own words\n\n## Your notes\n\nkeep me\n",
    );
    const forced = await run(
      (await open({ now: () => NOON })).commit(() =>
        guidePlan({ forced: true }),
      ),
    );
    expect(forced.guide?.kept).toMatch(/^\.bardo\//);
    expect(forced.guide?.notesKept).toBe(true);
    expect(text("AGENTS.md")).toContain("keep me");
    expect(text(forced.guide?.kept ?? "")).toBe(
      "# my own words\n\n## Your notes\n\nkeep me\n",
    );
    expect(forced.plan.warnings).toEqual([]);
  });

  it("is written again after an event that switches modules, and the switch refuses hand edits unless forced", async () => {
    rmSync(at("AGENTS.md"));
    const s = await open({ now: () => NOON });
    await readConfig(s);
    const c = await run(s.commit(() => moduleOn()));
    expect(c.guide).toEqual({ kept: null, notesKept: false });
    expect(text("AGENTS.md")).toContain("conomy");
    put("AGENTS.md", "# edited\n");
    put(
      "bardo.json",
      `${JSON.stringify({ ...JSON.parse(text("bardo.json")), modules: ["world"] }, null, 2)}\n`,
    );
    const s3 = await open({ now: () => NOON });
    await readConfig(s3);
    const e = await fail(s3.commit(() => moduleOn()));
    expect(e.code).toBe("GUIDE_EDITED");
    expect(text("AGENTS.md")).toBe("# edited\n");
    const forced = await run(
      (
        await (async () => {
          const s4 = await open({ now: () => NOON });
          await readConfig(s4);
          return s4;
        })()
      ).commit(() => moduleOn(true)),
    );
    expect(forced.guide?.kept).toMatch(/^\.bardo\//);
    expect(text("AGENTS.md")).not.toBe("# edited\n");
  });

  it("is not touched by an event that leaves bardo.json alone", async () => {
    rmSync(at("AGENTS.md"));
    await commitRecord("Quiet.");
    expect(existsSync(at("AGENTS.md"))).toBe(false);
  });
});

describe("the gates a commit stands behind", () => {
  it("refuses play while session zero is unfinished, but lets a build event through", async () => {
    const fresh = join(scratch(), "fresh");
    expect((await bardoIn(fresh, "init", fresh, "--name", "Gate")).code).toBe(
      0,
    );
    const s = await run(openStore(fresh, { now: () => NOON }));
    const e = await fail(s.commit(() => recordAt("Too soon.")));
    expect(e.code).toBe("SETUP_PENDING");
    expect(e.message).toMatch(
      /^Session zero is not finished, so play waits\. Next question: /,
    );
    expect(e.hint).toMatch(
      /^Run bardo setup, ask the player that one question/,
    );
    expect(existsSync(join(fresh, sessionPath(todayOf(NOON))))).toBe(false);
    // building the world is not play
    const built = await run(
      (await run(openStore(fresh, { now: () => NOON }))).commit(() =>
        addPlan([{ path: "npcs/miller.md", content: NEW_NPC("miller") }]),
      ),
    );
    expect(built.seq).toBe(2);
    // the phase is mirrored in the state it wrote
    expect(
      JSON.parse(readFileSync(join(fresh, ".bardo/state.json"), "utf8")),
    ).toHaveProperty("setup");
  });

  it("refuses everything but a resume while the game is paused", async () => {
    expect((await bardoIn(dir, "pause", "--reason", "break")).code).toBe(0);
    const e = await fail(
      (await open({ now: () => NOON })).commit(() => recordAt("x")),
    );
    expect(e).toMatchObject({
      code: "PAUSED",
      message:
        "The game is paused (a safety stop): nothing changes until bardo resume.",
    });
    expect((await bardoIn(dir, "resume")).code).toBe(0);
    expect((await commitRecord("Back.")).seq).toBe(3);
  });

  it("keeps the old campaigns' state free of the setup mirror", async () => {
    await commitRecord("Old.");
    expect(JSON.parse(text(".bardo/state.json"))).not.toHaveProperty("setup");
  });
});

describe("a path that leads nowhere safe", () => {
  it.skipIf(!canLink)(
    "sees a vanished or dangling entity file as one that was not there, and refuses once it is",
    async () => {
      symlinkSync(join(outside, "nothing.md"), at("npcs/ghost.md"));
      const s = await open({ now: () => NOON });
      expect((await run(s.entities)).map.has("ghost")).toBe(false);
      rmSync(at("npcs/ghost.md"));
      writeFileSync(at("npcs/ghost.md"), NEW_NPC("ghost"));
      expect(await fail(s.commit(() => recordAt("x")))).toMatchObject({
        code: "STALE",
        message: "npcs/ghost.md changed while the command ran.",
      });
    },
  );
});

/**
 * Makes the `nth` call of `op` on the campaign file `rel` fail with EBUSY (a code the store tells
 * no permission or link problem by), and returns what undoes it and whether it was reached.
 */
const failNth = (
  op:
    | "lstatSync"
    | "statSync"
    | "readFileSync"
    | "truncateSync"
    | "openSync"
    | "readlinkSync",
  root: string,
  rel: string,
  nth: number,
) => {
  const real = fs[op] as (...a: unknown[]) => unknown;
  let calls = 0;
  const state = { reached: false };
  // the store opens the campaign by its real path (macOS's /var is /private/var), and Windows
  // paths use backslashes: match the file by its path inside either spelling of the campaign
  const tops = [root, fs.realpathSync(root)].map(
    (r) => `${r.split("\\").join("/").replace(/\/$/, "")}/`,
  );
  (fs as unknown as Record<string, unknown>)[op] = (...a: unknown[]) => {
    const given = typeof a[0] === "string" ? a[0].split("\\").join("/") : "";
    if (tops.some((t) => given === `${t}${rel}`)) {
      calls++;
      if (calls === nth) {
        state.reached = true;
        throw Object.assign(new Error(`EBUSY: busy, ${op} '${a[0]}'`), {
          code: "EBUSY",
          syscall: op.replace("Sync", ""),
        });
      }
    }
    return real(...a);
  };
  syncBuiltinESMExports();
  return {
    state,
    undo: () => {
      (fs as unknown as Record<string, unknown>)[op] = real;
      syncBuiltinESMExports();
    },
  };
};

describe("a file system failure on a campaign file", () => {
  const OPS = [
    "lstatSync",
    "statSync",
    "readFileSync",
    "truncateSync",
    "openSync",
    "readlinkSync",
  ] as const;
  const RELS = [
    ".bardo/state.json",
    ".bardo/events.jsonl",
    ".bardo/dice.jsonl",
    ".bardo/pending.json",
    "bardo.json",
    "npcs/hollis.md",
    "characters/wren.md",
    ".bardo/undo/1.json",
  ];
  /** Every call of every op on every file, one at a time: each failure names the campaign file, the call and what Bardo was doing. */
  const sweep = async (
    label: string,
    setup: () => Promise<void>,
    act: () => Promise<unknown>,
    writes: (op: string, rel: string, nth: number) => boolean,
  ) => {
    let failures = 0;
    for (const op of OPS)
      for (const rel of RELS)
        for (let nth = 1; nth < 12; nth++) {
          cleanup(join(dir, ".."));
          dir = copyExample();
          made.push(join(dir, ".."));
          await setup();
          const f = failNth(op, dir, rel, nth);
          let outcome: { code?: string; message?: string } | null = null;
          try {
            await act();
          } catch (e) {
            outcome = e as { code?: string; message?: string };
          } finally {
            f.undo();
          }
          if (!f.state.reached) break;
          if (outcome === null) continue;
          failures++;
          const word = writes(op, rel, nth) ? "written" : "read";
          expect(outcome.message, `${label}: ${op} #${nth} on ${rel}`).toBe(
            `${rel} could not be ${word}: file system error EBUSY (${op.replace("Sync", "")}).`,
          );
          expect(outcome.code).toBe("INTERNAL");
        }
    return failures;
  };

  it.skipIf(!posix)(
    "while a commit checks its files and reads the campaign, names the file and says it was read",
    async () => {
      const failures = await sweep(
        "commit",
        async () => {},
        async () =>
          run((await open({ now: () => NOON })).commit(() => recordAt("x"))),
        (op, rel, _nth) =>
          op === "openSync" &&
          (rel === ".bardo/events.jsonl" || rel === ".bardo/dice.jsonl"),
      );
      expect(failures).toBe(22);
    },
    60_000 * SLOW,
  );

  it.skipIf(!posix)(
    "while a stopped commit is finished over a torn log line, names the file and what Bardo was doing",
    async () => {
      const failures = await sweep(
        "recover",
        async () => {
          await commitRecord("One.");
          await Effect.runPromise(
            Effect.exit(
              recording(
                await open({ now: () => NOON, fault: dieAt("state") }),
                "Two.",
              ),
            ).pipe(Effect.provide(NodeServices.layer)),
          );
          const journal = JSON.parse(text(".bardo/pending.json"));
          writeFileSync(
            at(".bardo/events.jsonl"),
            `${text(".bardo/events.jsonl")}${journal.event.slice(0, 25)}`,
          );
        },
        async () => run((await open({ now: () => NOON })).recover),
        (op, rel, nth) =>
          rel === ".bardo/events.jsonl" &&
          (op === "truncateSync" ||
            (op === "readFileSync" && nth > 1) ||
            (op === "openSync" && nth > 4)),
      );
      expect(failures).toBe(29);
    },
    60_000 * SLOW,
  );

  it.skipIf(!posix)(
    "while the entities are read, a torn log is repaired, or a commit appends, names the file and what Bardo was doing",
    async () => {
      const entities = await sweep(
        "entities",
        async () => {},
        async () => run((await open()).entities),
        () => false,
      );
      expect(entities).toBe(6);
      const repairing = await sweep(
        "repair",
        async () => {
          await commitRecord("One.");
          await commitRecord("Two.");
          writeFileSync(
            at(".bardo/events.jsonl"),
            text(".bardo/events.jsonl").slice(0, -20),
          );
        },
        async () =>
          run((await open({ now: () => NOON })).commitRepairing(repairPlan)),
        (op, rel, nth) =>
          rel === ".bardo/events.jsonl" && op === "openSync" && nth > 6,
      );
      expect(repairing).toBe(27);
    },
    60_000 * SLOW,
  );
});

describe("the plan a commit will write", () => {
  const writing = (path: string, content = "x", command = "record") =>
    plan({ command, summary: "s", output: 1, changes: [{ path, content }] });

  it("refuses a file a coding agent loads as instructions, naming it, before any other check", async () => {
    const e = await fail(
      (await open()).commit(() => writing("npcs/Agents.md")),
    );
    expect(e).toMatchObject({ code: "AGENT_FILE_NAME" });
    expect(e.message).toMatch(
      /^npcs\/Agents\.md is named like a file a coding agent loads as instructions/,
    );
    expect(e.hint).toMatch(/^Rename the file and its id by hand/);
    const top = await fail((await open()).commit(() => writing("AGENTS.md")));
    expect(top.code).toBe("AGENT_FILE_NAME");
  });

  it("refuses a file that would not read back, with the file kind's own refusal", async () => {
    const e = await fail(
      (await open()).commit(() => writing("bardo.json", "{not json", "add")),
    );
    expect(e.code).not.toBe("INTERNAL");
    expect(existsSync(at(".bardo/events.jsonl"))).toBe(false);
  });

  it("refuses a path Bardo never writes, and a file kind the event may not write, naming them", async () => {
    const own = await fail(
      (await open()).commit(() => writing(".bardo/state.json")),
    );
    expect(own).toMatchObject({
      code: "INTERNAL",
      message: "Unsafe path .bardo/state.json.",
    });
    const kind = await fail(
      (await open()).commit(() => writing("npcs/miller.md", NEW_NPC("miller"))),
    );
    expect(kind).toMatchObject({
      code: "INTERNAL",
      message: "A record event may not write npcs/miller.md.",
    });
    const unsafe = await fail(
      (await open()).commit(() => writing("../evil.md")),
    );
    expect(unsafe).toMatchObject({
      code: "INTERNAL",
      message: "Unsafe path ../evil.md.",
    });
  });

  it("refuses an event of a module whose bardo.json is gone or unreadable", async () => {
    rmSync(at("bardo.json"));
    const e = await fail(
      (await open()).commit(() =>
        plan({
          command: "fight",
          summary: "s",
          output: 1,
          data: { action: "end" },
        }),
      ),
    );
    expect(e).toMatchObject({
      code: "BAD_CAMPAIGN",
      message: "bardo.json cannot be read.",
      hint: "Fix bardo.json by hand.",
    });
  });

  it("refuses an undo image or a pruned one that would go outside the campaign, or onto a folder", async () => {
    mkdirSync(at(".bardo/undo/1.json"), { recursive: true });
    const e = await fail(
      (await open({ now: () => NOON })).commit(() => recordAt("x")),
    );
    expect(e).toMatchObject({
      code: "BAD_FILE",
      message: ".bardo/undo/1.json is not a regular file.",
    });
    cleanup(join(dir, ".."));
    dir = copyExample();
    made.push(join(dir, ".."));
    const s = await open({ now: () => NOON });
    await run(s.commit(() => recordAt("one")));
    const st = JSON.parse(text(".bardo/state.json"));
    put(
      ".bardo/state.json",
      `${JSON.stringify({ ...st, revision: UNDO_KEEP })}\n`,
    );
    rmSync(at(undoBlobPath(1)));
    mkdirSync(at(undoBlobPath(1)));
    const pruned = await fail(
      (await open({ now: () => NOON })).commit(() => recordAt("two")),
    );
    expect(pruned).toMatchObject({
      code: "BAD_FILE",
      message: ".bardo/undo/1.json is not a regular file.",
    });
  });

  it.skipIf(!canLink)(
    "refuses an undo image that would be written through a link out of the campaign",
    async () => {
      mkdirSync(join(outside, "undo"));
      symlinkSync(join(outside, "undo"), at(".bardo/undo"), "dir");
      const e = await fail(
        (await open({ now: () => NOON })).commit(() => recordAt("x")),
      );
      expect(e).toMatchObject({
        code: "BAD_FILE",
        message:
          ".bardo/undo/1.json leads outside the campaign through a symbolic link.",
        hint: "Replace the link with a real file or folder.",
      });
      expect(readdirSync(join(outside, "undo"))).toEqual([]);
    },
  );

  it("prunes the oldest undo image from the commit after the one that keeps the last UNDO_KEEP", async () => {
    await commitRecord("One.");
    for (const [revision, prune] of [
      [UNDO_KEEP - 1, null],
      [UNDO_KEEP, undoBlobPath(1)],
    ] as const) {
      const st = JSON.parse(text(".bardo/state.json"));
      put(".bardo/state.json", `${JSON.stringify({ ...st, revision })}\n`);
      await Effect.runPromise(
        Effect.exit(
          recording(
            await open({ now: () => NOON, fault: dieAt("undo") }),
            `At ${revision}.`,
          ),
        ).pipe(Effect.provide(NodeServices.layer)),
      );
      expect(
        JSON.parse(text(".bardo/pending.json")).prune,
        String(revision),
      ).toBe(prune);
      rmSync(at(".bardo/pending.json"));
    }
  });
});

describe("the day's session parts, finely", () => {
  const today = todayOf(NOON);
  const seenSession = async () => {
    let seen: string | null = "unset";
    await run(
      (await open({ now: () => NOON })).commitWitnessed((w) => {
        seen = w.session;
        return recordAt("w");
      }),
    );
    return seen;
  };
  it("takes the highest part number, not the last name, and reads more than one digit", async () => {
    put(sessionPath(today), "# one\n");
    put(sessionPartPath(today, 9), "# nine\n");
    put(sessionPartPath(today, 10), "# ten\n");
    put(sessionPartPath(today, 2), "# two\n");
    expect(await seenSession()).toBe("# ten\n");
    expect(text(sessionPartPath(today, 10))).toBe("# w\n");
  });
  it("takes only a whole name of the day's form for a part, wherever it stands", async () => {
    put(sessionPath(today), "# one\n");
    put(`sessions/x${today}-9.md`, "# junk\n");
    put(`sessions/${today}-9.md.bak`, "# junk\n");
    put(`sessions/${today}-9.mdx`, "# junk\n");
    put(`sessions/${today.replace(/-\d+$/, "-99")}-7.md`, "# other day\n");
    expect(await seenSession()).toBe("# one\n");
    expect(text(sessionPath(today))).toBe("# w\n");
  });
  it("moves to a new part at exactly the part size, not one byte before", async () => {
    put(sessionPath(today), "x".repeat(1024 * 1024 - 1));
    expect(await seenSession()).toBe("x".repeat(1024 * 1024 - 1));
    expect(text(sessionPath(today))).toBe("# w\n");
    put(sessionPath(today), "x".repeat(1024 * 1024));
    expect(await seenSession()).toBeNull();
    expect(text(sessionPartPath(today, 2))).toBe("# w\n");
  });
  it("counts a part by its bytes, not its characters", async () => {
    put(sessionPath(today), "\u00e9".repeat(600_000));
    expect(await seenSession()).toBeNull();
    expect(text(sessionPartPath(today, 2))).toBe("# w\n");
  });
  it("leaves a noop or a refusal in a later part alone, and moves only the session change", async () => {
    put(sessionPath(today), "x".repeat(1024 * 1024));
    const s = await open({ now: () => NOON });
    const noop = await run(
      s.commitWitnessed(() => ({ noop: true as const, output: "n" })),
    );
    expect(noop).toMatchObject({ noop: true, output: "n" });
    const refused = await fail(
      s.commitWitnessed(() => ({
        _tag: "Refusal" as const,
        code: "BAD_INPUT" as const,
        message: "No.",
        hint: null,
      })),
    );
    expect(refused.message).toBe("No.");
  });
  it("says what failed when the knowledge it needs keeps changing, after four rounds", async () => {
    let n = 0;
    const e = await fail(
      (await open({ now: () => NOON })).commitWitnessed((w) => {
        w.knowledge(`h${n++}`);
        return recordAt("never");
      }),
    );
    expect(e).toMatchObject({
      code: "INTERNAL",
      message: "Knowledge kept changing while deciding.",
    });
    expect(n).toBe(4);
  });
});

describe("a decision made again after the upgrade", () => {
  beforeEach(() => {
    cleanup(join(dir, ".."));
    dir = copyShippedExample();
    made.push(join(dir, ".."));
  });
  const addConfig = (s: Awaited<ReturnType<typeof open>>, name: string) =>
    Effect.gen(function* () {
      const old = (yield* s.read("bardo.json")) ?? "";
      return plan({
        command: "add",
        summary: "rename",
        output: null,
        changes: [
          {
            path: "bardo.json",
            content: old.replace("The Millbrook Bell", name),
          },
        ],
      });
    });
  it("writes a decision that still holds the old format at the new one", async () => {
    const s = await open({ now: () => NOON });
    const old = await run(s.read("bardo.json"));
    await run(
      s.commit(() =>
        plan({
          command: "add",
          summary: "rename",
          output: null,
          changes: [
            {
              path: "bardo.json",
              content: (old ?? "").replace("The Millbrook Bell", "Renamed"),
            },
          ],
        }),
      ),
    );
    const config = JSON.parse(text("bardo.json"));
    expect(config.bardo).toBe(2);
    expect(config.name).toBe("Renamed");
    expect(events().map((e) => e.command)).toEqual(["upgrade", "add"]);
  });
  it("is refused again when the second decision asks for a secret that is not one", async () => {
    const st = { bardo: 1, revision: 0, clock: 0, secret: "nope" };
    put(".bardo/state.json", `${JSON.stringify(st)}\n`);
    let calls = 0;
    const e = await fail(
      (await open({ now: () => NOON })).commit((ctx) => {
        calls++;
        if (calls === 2) secretOf(ctx);
        return recordAt("x");
      }),
    );
    expect(e.code).toBe("BAD_CAMPAIGN");
    expect(e.message).toMatch(/does not hold a campaign secret/);
    expect(calls).toBe(2);
  });
  it("answers a second noop with its own warnings and the new revision", async () => {
    let calls = 0;
    const r = await run(
      (await open({ now: () => NOON })).commit(() => {
        calls++;
        return calls === 1
          ? recordAt("x")
          : {
              noop: true as const,
              output: "o",
              warnings: [{ code: "W2", message: "second" }] as never,
            };
      }),
    );
    expect(r).toMatchObject({
      noop: true,
      seq: 1,
      output: "o",
      warnings: [{ code: "W2" }],
    });
    cleanup(join(dir, ".."));
    dir = copyShippedExample();
    made.push(join(dir, ".."));
    calls = 0;
    const plain = await run(
      (await open({ now: () => NOON })).commit(() =>
        ++calls === 1 ? recordAt("x") : { noop: true as const, output: "o" },
      ),
    );
    expect(plain).toMatchObject({ warnings: [] });
  });
  it("forgets what the first decision read, so the second reads the upgraded files", async () => {
    const s = await open({ now: () => NOON });
    const seen: number[] = [];
    await run(
      s.commit(() =>
        Effect.gen(function* () {
          const c = JSON.parse((yield* s.read("bardo.json")) ?? "{}");
          seen.push(c.bardo);
          return yield* addConfig(s, "Again");
        }),
      ),
    );
    expect(seen).toEqual([1, 2]);
  });
});

describe("commitProbed's context", () => {
  it("numbers the event after the log's tail or the state's revision, whichever is later", async () => {
    await commitRecord("One.");
    const st = JSON.parse(text(".bardo/state.json"));
    put(".bardo/state.json", `${JSON.stringify({ ...st, revision: 7 })}\n`);
    const seen: number[] = [];
    await run(
      (await open()).commitProbed((ctx) => {
        seen.push(ctx.seq);
        return { noop: true as const, output: 1 };
      }),
    );
    expect(seen).toEqual([8]);
  });
});

describe("clearGuards and repairs, at their edges", () => {
  it("answers nothing for a campaign with no .bardo folder", async () => {
    rmSync(at(".bardo"), { recursive: true });
    expect(await run((await open()).clearGuards)).toEqual([]);
  });
  it("names a third repair at one instant -3-", async () => {
    await commitRecord("One.");
    const stamp = NOON.toISOString().replace(/[:.]/g, "-");
    const archives: string[] = [];
    for (let i = 0; i < 3; i++) {
      writeFileSync(
        at(".bardo/events.jsonl"),
        `${text(".bardo/events.jsonl")}{"v":1,"seq`,
      );
      const r = await run(
        (await open({ now: () => NOON })).commitRepairing(repairPlan),
      );
      archives.push(r.repaired[0]?.archive ?? "");
    }
    expect(archives).toEqual([
      `.bardo/damaged/${stamp}-events.jsonl`,
      `.bardo/damaged/${stamp}-2-events.jsonl`,
      `.bardo/damaged/${stamp}-3-events.jsonl`,
    ]);
  });
  it("treats a log of blank lines as empty: the first event still names every tracked file", async () => {
    put(".bardo/events.jsonl", "\n \n");
    await commitRecord("First.");
    expect(events().at(-1).files.length).toBe(15);
  });
  it("cannot be opened on a campaign folder that is not there", async () => {
    const e = await fail(
      (
        await run(openStore(join(outside, "missing"), { now: () => NOON }))
      ).commit(() => recordAt("x")),
    );
    expect(e.code).toBe("INTERNAL");
    expect(e.message).toBe(
      "File system error: The campaign folder cannot be resolved.",
    );
  });
});

describe("entities, finely", () => {
  it("keeps an id for the folders before factions/, and a shared id once", async () => {
    put(
      "factions/dupe.md",
      '---\nbardo: faction\nid: hollis\nname: "Not Hollis"\n---\n',
    );
    put(
      "factions/other.md",
      '---\nbardo: faction\nid: hollis\nname: "Also not"\n---\n',
    );
    const all = await run((await open()).entities);
    expect(all.map.get("hollis")?.header).toMatchObject({
      kind: "npc",
      name: "Hollis",
    });
    expect(all.map.size).toBe(9);
    expect(all.paths.has("factions/dupe.md")).toBe(true);
  });

  it("reads a faction's file as a faction, and any other kind's in factions/ as no entity", async () => {
    put(
      "factions/guild.md",
      '---\nbardo: faction\nid: guild\nname: "Guild"\n---\n',
    );
    put(
      "factions/mistake.md",
      '---\nbardo: npc\nid: mistake\nname: "M"\nat: square\n---\n',
    );
    put("factions/broken.md", "---\nbardo: faction\nid: [\n---\n");
    const all = await run((await open()).entities);
    expect(all.map.get("guild")?.header.kind).toBe("faction");
    expect(all.map.has("mistake")).toBe(false);
    expect(all.map.has("broken")).toBe(false);
  });

  it("finds an entity by the id its header holds, wherever its file is named", async () => {
    put(
      "npcs/hollis.md",
      `${text("npcs/hollis.md").replace("id: hollis", "id: elsewhere")}`,
    );
    const s = await open();
    expect(await run(s.entity("hollis"))).toBeNull();
    expect((await run(s.entity("elsewhere")))?.path).toBe("npcs/hollis.md");
  });

  it("refuses a duplicate id when it is read, naming both files and no hint", async () => {
    put("npcs/twin.md", text("npcs/hollis.md"));
    const e = await fail((await open()).entities);
    expect(e.code).toBe("BAD_FILE");
    expect(e.message).toMatch(
      /^npcs\/(hollis|twin)\.md and npcs\/(hollis|twin)\.md both use the id hollis\.$/,
    );
    expect(e.hint).toBeNull();
  });

  it("refuses to write over an entity file the command never loaded, and over one loaded that has changed", async () => {
    const s = await open({ now: () => NOON });
    const rewrite = addPlan([
      { path: "npcs/hollis.md", content: `${text("npcs/hollis.md")}\nMore.\n` },
    ]);
    expect(await fail(s.commit(() => rewrite))).toMatchObject({
      code: "STALE",
      message: "npcs/hollis.md changed while the command ran.",
    });
    const t = await open({ now: () => NOON });
    await run(t.entities);
    expect((await run(t.commit(() => rewrite))).seq).toBe(1);
    expect(text("npcs/hollis.md")).toMatch(/More\.\n$/);
  });

  it("keeps the index to entity files: a session log is never an entry", async () => {
    await commitRecord("A beat.");
    const { entries, bad } = indexOnDisk();
    expect(bad).toEqual([]);
    expect(
      [...entries.keys()].every((k) =>
        /^(characters|npcs|places|things)\/[^/]+\.md$/.test(k),
      ),
    ).toBe(true);
  });
});

describe("the setup world, state and files that cannot be read", () => {
  it("says the phase, the party and the revision of the campaign", async () => {
    await commitRecord("One.");
    const w = await run((await open()).setupWorld);
    expect(w).toMatchObject({
      revision: 1,
      party: ["wren", "tamsin"],
      sessionZeroText: null,
    });
    expect(w.events).toHaveLength(1);
    expect(w.phase).toBe("legacy");
  });
  it("falls back to no party and no revision when bardo.json or the state cannot be read", async () => {
    await commitRecord("One.");
    put("bardo.json", "{broken");
    expect(await run((await open()).setupWorld)).toMatchObject({
      party: [],
      revision: 1,
    });
    put(".bardo/state.json", "garbage");
    expect(await run((await open()).setupWorld)).toMatchObject({
      party: [],
      revision: 0,
      mirror: null,
    });
  });
  it("starts a campaign over when the log it cannot read is all there is of its events", async () => {
    rmSync(at(".bardo/state.json"));
    mkdirSync(at(".bardo/events.jsonl"));
    expect(await run((await open()).state)).toEqual({
      bardo: 1,
      revision: 0,
      clock: 0,
    });
  });
  it("lets a log that cannot be read speak for itself, not as a missing one", async () => {
    await commitRecord("One.");
    rmSync(at(".bardo/events.jsonl"));
    mkdirSync(at(".bardo/events.jsonl"));
    expect(await run((await open()).state)).toMatchObject({ revision: 1 });
  });
  it.skipIf(!posix)(
    "reports no unwritable folder for one that is not there yet",
    async () => {
      rmSync(at("npcs"), { recursive: true });
      expect(await run((await open()).unwritableFolders)).toEqual([]);
    },
  );
});

describe("a rename that is busy", () => {
  const busy = (times: number) => {
    const seen = { calls: 0 };
    const layer = Layer.effect(FileSystem.FileSystem)(
      Effect.gen(function* () {
        const real = yield* FileSystem.FileSystem;
        return {
          ...real,
          rename: (from: string, to: string) =>
            Effect.suspend(() => {
              seen.calls++;
              return seen.calls <= times
                ? Effect.fail(
                    PlatformError.systemError({
                      _tag: "PermissionDenied",
                      module: "FileSystem",
                      method: "rename",
                      cause: errno("EPERM", "rename"),
                    }),
                  )
                : real.rename(from, to);
            }),
        } as FileSystem.FileSystem;
      }),
    ).pipe(Layer.provide(NodeServices.layer));
    return { seen, layer };
  };
  const commitOn = (layer: Layer.Layer<FileSystem.FileSystem>) =>
    Effect.runPromise(
      openStore(dir, { now: () => NOON }).pipe(
        Effect.flatMap((st) => st.commit(() => recordAt("Busy."))),
        Effect.provide(layer),
        Effect.provide(Path.layer),
      ) as Effect.Effect<{ seq: number }, unknown, never>,
    );

  it("is tried again a few times and then goes through", async () => {
    const f = busy(3);
    expect((await commitOn(f.layer)).seq).toBe(1);
    expect(f.seen.calls).toBe(16);
    expect(readdirSync(at(".bardo")).filter((n) => n.endsWith(".tmp"))).toEqual(
      [],
    );
  });

  it("is given up after ten tries, naming the file, and leaves no temp file", async () => {
    const f = busy(1000);
    const e = (await commitOn(f.layer).catch((x) => x)) as {
      code: string;
      message: string;
    };
    expect(f.seen.calls).toBe(10);
    expect(e.code).toBe("INTERNAL");
    // on Windows an EPERM is not taken for a permission (a file another program is deleting
    // gives it too), so the failure names the call instead
    expect(e.message).toMatch(
      posix
        ? /^[^ ]+ cannot be written: Bardo may not write there \(operation not permitted\)\.$/
        : /^[^ ]+ could not be written: file system error EPERM \(FileSystem\.rename\)\.$/,
    );
    expect(readdirSync(at(".bardo")).filter((n) => n.endsWith(".tmp"))).toEqual(
      [],
    );
  });
});

// --- second pass (#60): what the first left -------------------------------------------------

describe("second pass: the undo prune path's reach", () => {
  const atRevision = (revision: number) => {
    const st = JSON.parse(text(".bardo/state.json"));
    put(".bardo/state.json", `${JSON.stringify({ ...st, revision })}\n`);
  };
  const firstCommit = async () => {
    await run((await open({ now: () => NOON })).commit(() => recordAt("one")));
  };

  it("looks for no pruned image at the commit that keeps exactly UNDO_KEEP", async () => {
    await firstCommit();
    atRevision(UNDO_KEEP - 1);
    // a folder where a pruned image 0 would be: only a commit that wrongly prunes it refuses
    mkdirSync(at(undoBlobPath(0)));
    const s = await open({ now: () => NOON });
    expect(
      (await run(s.commit(() => recordPlan("two", "2031-06-08")))).seq,
    ).toBe(UNDO_KEEP);
    expect(existsSync(at(undoBlobPath(1)))).toBe(true);
  });

  it("looks for no pruned image at the first commit", async () => {
    mkdirSync(at(undoBlobPath(1 - UNDO_KEEP)), { recursive: true });
    mkdirSync(at(undoBlobPath(1 + UNDO_KEEP)), { recursive: true });
    const s = await open({ now: () => NOON });
    expect((await run(s.commit(() => recordAt("one")))).seq).toBe(1);
  });

  it("looks for the pruned image UNDO_KEEP back, and for no other", async () => {
    await firstCommit();
    atRevision(UNDO_KEEP);
    mkdirSync(at(undoBlobPath(UNDO_KEEP + 1 + UNDO_KEEP)), { recursive: true });
    mkdirSync(at(undoBlobPath(UNDO_KEEP + 1 - 1)), { recursive: true });
    mkdirSync(at(undoBlobPath(UNDO_KEEP + 1)), { recursive: true });
    rmSync(at(undoBlobPath(UNDO_KEEP + 1)), { recursive: true });
    const s = await open({ now: () => NOON });
    expect(
      (await run(s.commit(() => recordPlan("two", "2031-06-08")))).seq,
    ).toBe(UNDO_KEEP + 1);
    expect(existsSync(at(undoBlobPath(1)))).toBe(false);
  });

  it.skipIf(!canLink)(
    "refuses a pruned image that is a link out of the campaign",
    async () => {
      await firstCommit();
      atRevision(UNDO_KEEP);
      rmSync(at(undoBlobPath(1)));
      writeFileSync(join(outside, "keep.json"), "{}");
      symlinkSync(join(outside, "keep.json"), at(undoBlobPath(1)));
      const e = await fail(
        (await open({ now: () => NOON })).commit(() =>
          recordPlan("two", "2031-06-08"),
        ),
      );
      expect(e).toMatchObject({
        code: "BAD_FILE",
        message:
          ".bardo/undo/1.json leads outside the campaign through a symbolic link.",
      });
      expect(readFileSync(join(outside, "keep.json"), "utf8")).toBe("{}");
    },
  );
});

describe("second pass: an entity found on a case-insensitive file system", () => {
  // npcs/hollis.md opens npcs/Hollis.md there, and the listing names only Hollis.md: a link
  // for the open and a listing without the link's name stand in for that on Linux
  it.skipIf(!canLink || process.platform !== "linux")(
    "is not taken for a file named after the id: the scan finds it by its own name",
    async () => {
      const own = text("npcs/hollis.md");
      rmSync(at("npcs/hollis.md"));
      put("npcs/Hollis.md", own);
      symlinkSync("Hollis.md", at("npcs/hollis.md"));
      const layer = Layer.effect(FileSystem.FileSystem)(
        Effect.gen(function* () {
          const real = yield* FileSystem.FileSystem;
          return {
            ...real,
            readDirectory: (p: string, o?: { readonly recursive?: boolean }) =>
              real
                .readDirectory(p, o)
                .pipe(
                  Effect.map((names) => names.filter((n) => n !== "hollis.md")),
                ),
          } as FileSystem.FileSystem;
        }),
      ).pipe(Layer.provide(NodeServices.layer));
      const found = await Effect.runPromise(
        openStore(dir).pipe(
          Effect.flatMap((s) =>
            Effect.all([s.read("npcs/hollis.md"), s.entity("hollis")]),
          ),
          Effect.provide(layer),
          Effect.provide(Path.layer),
        ) as Effect.Effect<[string | null, { path: string } | null], unknown>,
      );
      expect(found[0]).toBe(own);
      expect(found[1]?.path).toBe("npcs/Hollis.md");
    },
  );
});

const one = (text: string) => () => ({ text });
describe("second pass: keeper's eviction stops at the limit", () => {
  const held = (keep: ReturnType<typeof keeper>, names: string[]) =>
    names.filter((n) => {
      let prev: unknown;
      keep(n, (p) => {
        prev = p;
        return p ?? { text: "" };
      });
      return prev !== undefined;
    });

  it("keeps the newest files up to the file limit when one more arrives", () => {
    const keep = keeper({ files: 2, chars: 100 });
    keep("a", one("1"));
    keep("b", one("2"));
    keep("c", one("3"));
    expect(held(keep, ["c"])).toEqual(["c"]);
    expect(held(keep, ["b"])).toEqual(["b"]);
    expect(held(keep, ["a"])).toEqual([]);
  });

  it("keeps the newest entries whose texts fit the character limit, the last one sitting exactly on it", () => {
    const keep = keeper({ files: 10, chars: 6 });
    keep("a", one("aa"));
    keep("b", one("bb"));
    keep("c", one("cc"));
    keep("d", one("dd"));
    expect(held(keep, ["d"])).toEqual(["d"]);
    expect(held(keep, ["c"])).toEqual(["c"]);
    expect(held(keep, ["b"])).toEqual(["b"]);
    expect(held(keep, ["a"])).toEqual([]);
  });
});

describe("second pass: paths and entity scans", () => {
  it.skipIf(!canLink)(
    "resolves a dot-dot segment before any link, never through it",
    async () => {
      mkdirSync(join(outside, "deep"));
      writeFileSync(join(outside, "hollis.md"), "outside\n");
      symlinkSync(join(outside, "deep"), at("npcs/via"), "dir");
      const s = await open();
      // npcs/via/../hollis.md is npcs/hollis.md; through the link it would be outside/hollis.md
      expect(await run(s.readRaw("npcs/via/../hollis.md"))).toBe(
        text("npcs/hollis.md"),
      );
      expect((await fail(s.readRaw("npcs/via/.."))).message).toBe(
        "npcs/via/.. is not a regular file.",
      );
      symlinkSync(join(outside, "deep"), at("hop"), "dir");
      expect((await fail(s.readRaw("hop/.."))).message).toBe(
        "hop/.. is not a regular file.",
      );
    },
  );

  it("refuses a campaign secret that only reads as one", () => {
    const hex = "c0ffeec0ffeec0ffeec0ffeec0ffee42";
    expect(secretInvalid({ [SECRET_STATE_KEY]: hex } as never)).toBe(false);
    expect(secretInvalid({ [SECRET_STATE_KEY]: [hex] } as never)).toBe(true);
    expect(
      secretInvalid({ [SECRET_STATE_KEY]: { toString: () => hex } } as never),
    ).toBe(true);
  });

  it("adopts a hand-broken entity file without protecting anything for it", async () => {
    put("npcs/broken.md", "---\nbardo: npc\nid: [\n---\n");
    await commitRecord("First.");
    const hash = sha256Hex(text("npcs/broken.md"));
    const s = await open({ now: () => NOON });
    await run(
      s.commit(() =>
        recordReading(s, "Adopt.").pipe(
          Effect.map((p) => ({
            ...p,
            adopt: [{ path: "npcs/broken.md", hash }],
          })),
        ),
      ),
    );
    const last = events().at(-1);
    expect(last.files).toContainEqual({
      path: "npcs/broken.md",
      before: hash,
      after: hash,
    });
    expect(last.protect).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")(
    "refuses an entity folder holding a file whose name is not a safe path",
    async () => {
      put(
        "npcs/con.md",
        text("npcs/hollis.md").replace("id: hollis", "id: con"),
      );
      const e = await fail((await open()).entities);
      expect(e).toMatchObject({
        code: "INTERNAL",
        message: "Unsafe path npcs/con.md.",
      });
    },
  );

  it("reads a new entity a command's plan writes with its kind in the event's sights", async () => {
    expect(
      (
        await bardoIn(
          dir,
          "add",
          "thing",
          "Coins",
          "--at",
          "wren",
          "--quantity",
          "10",
        )
      ).code,
    ).toBe(0);
    expect(
      (await bardoIn(dir, "give", "coins", "--to", "tamsin", "--count", "3"))
        .code,
    ).toBe(0);
    const give = events().at(-1);
    const split = give.files
      .map((f: { path: string }) => f.path)
      .find((p: string) => /^things\/coins-[0-9a-f]+\.md$/.test(p));
    const id = String(split).slice("things/".length, -".md".length);
    expect(give.sights.by[":party"].names).toContainEqual({
      id,
      kind: "thing",
    });
  });
});

describe("second pass: refusals before anything is written", () => {
  it.skipIf(!posix)(
    "a log with another name is refused at the start, with no journal and no event written, and check reports it",
    async () => {
      await commitRecord("One.");
      const before = text(".bardo/events.jsonl");
      linkSync(at(".bardo/events.jsonl"), at("story/copy-of-events.md"));
      const s = await open({ now: () => NOON });
      const e = await fail(s.commit(() => recordAt("x")));
      expect(e.message).toBe(
        ".bardo/events.jsonl has another name (a hard link), so Bardo will not append to it.",
      );
      expect(existsSync(at(".bardo/pending.json"))).toBe(false);
      expect(text(".bardo/events.jsonl")).toBe(before);
      expect((await run(s.ownFileProblems)).map((p) => p.message)).toEqual([
        e.message,
      ]);
    },
  );

  it.skipIf(!posix)(
    "a dice log with another name is refused even when the command rolls nothing to append",
    async () => {
      await commitRecord("One.");
      put(".bardo/dice.jsonl", "");
      linkSync(at(".bardo/dice.jsonl"), at("story/copy-of-dice.md"));
      const e = await fail(
        (await open({ now: () => NOON })).commit(() => recordAt("x")),
      );
      expect(e.message).toBe(
        ".bardo/dice.jsonl has another name (a hard link), so Bardo will not append to it.",
      );
      expect(existsSync(at(".bardo/pending.json"))).toBe(false);
    },
  );

  it.skipIf(!canLink)(
    "an undo image that would be written through a link out of the campaign is refused with no journal written",
    async () => {
      mkdirSync(join(outside, "undo"));
      symlinkSync(join(outside, "undo"), at(".bardo/undo"), "dir");
      const e = await fail(
        (await open({ now: () => NOON })).commit(() => recordAt("x")),
      );
      expect(e.message).toBe(
        ".bardo/undo/1.json leads outside the campaign through a symbolic link.",
      );
      expect(existsSync(at(".bardo/pending.json"))).toBe(false);
      expect(existsSync(at(".bardo/events.jsonl"))).toBe(false);
      expect(existsSync(at(sessionPath(todayOf(NOON))))).toBe(false);
    },
  );

  it.skipIf(!canLink)(
    "writeAtomic refuses a folder that is a link out of the campaign",
    async () => {
      mkdirSync(join(outside, "places"));
      rmSync(at("places"), { recursive: true });
      symlinkSync(join(outside, "places"), at("places"), "dir");
      const e = await fail((await open()).writeAtomic("places/new.md", "x"));
      expect(e).toMatchObject({
        code: "BAD_FILE",
        message:
          "places/new.md leads outside the campaign through a symbolic link.",
        hint: "Replace the link with a real file or folder.",
      });
      expect(readdirSync(join(outside, "places"))).toEqual([]);
    },
  );
});

describe("second pass: the entity index after a commit", () => {
  const indexed = () => indexOnDisk().entries;

  it("holds no entry for a file that is not an entity file", async () => {
    await commitRecord("Plain.");
    const paths = [...indexed().keys()];
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths)
      expect(p, p).toMatch(
        /^(characters|npcs|places|things|factions)\/[^/]+\.md$/,
      );
    expect(paths).not.toContain(sessionPath(todayOf(NOON)));
  });

  it("drops the entry of an entity file a plan removes", async () => {
    await commitRecord("First.");
    expect(indexed().has("npcs/hollis.md")).toBe(true);
    const s = await open({ now: () => NOON });
    await run(s.entities);
    await run(
      s.commit(() =>
        addPlan([{ path: "npcs/hollis.md", remove: true } as never]),
      ),
    );
    expect(indexed().has("npcs/hollis.md")).toBe(false);
  });

  it("records the header of a faction in factions/ and of an entity written beside it", async () => {
    const s = await open({ now: () => NOON });
    await run(
      s.commit(() =>
        addPlan([
          {
            path: "factions/guild.md",
            content: '---\nbardo: faction\nid: guild\nname: "Guild"\n---\n',
          },
          { path: "npcs/miller.md", content: NEW_NPC("miller") },
        ]),
      ),
    );
    const e = indexed();
    expect(e.get("factions/guild.md")?.header).toMatchObject({
      kind: "faction",
      id: "guild",
    });
    expect(e.get("npcs/miller.md")?.header).toMatchObject({
      kind: "npc",
      id: "miller",
    });
  });
});

describe("second pass: the day's session parts", () => {
  it("takes only a file named exactly for a numbered part, ending in .md", async () => {
    const today = todayOf(NOON);
    put(`sessions/${today}-9.md.md`, "# stray\n");
    let seen: string | null = "unset";
    await run(
      (await open({ now: () => NOON })).commitWitnessed((w) => {
        seen = w.session;
        return recordAt("w");
      }),
    );
    expect(seen).toBeNull();
    expect(existsSync(at(sessionPath(today)))).toBe(true);
    expect(existsSync(at(`sessions/${today}-9.md`))).toBe(false);
  });
});

describe("second pass: limits and unresolvable roots", () => {
  it.skipIf(process.platform === "win32")(
    "reads exactly MAX_ENTITIES entity files, and no more than that",
    async () => {
      const total = (await run((await open()).entities)).paths.size;
      mkdirSync(at("things"), { recursive: true });
      const body = '---\nbardo: thing\nid: x\nname: "X"\n---\n';
      for (let i = 0; i < MAX_ENTITIES - total; i++)
        writeFileSync(
          at(`things/pad${i}.md`),
          body.replace("id: x", `id: pad${i}`),
        );
      expect((await run((await open()).entities)).paths.size).toBe(
        MAX_ENTITIES,
      );
      writeFileSync(at("things/padx.md"), body.replace("id: x", "id: padx"));
      expect((await fail((await open()).entities)).code).toBe(
        "TOO_MANY_ENTITIES",
      );
    },
    60_000 * SLOW,
  );

  it("leaves a file at the shard number past the last alone", async () => {
    put(`.bardo/index/${INDEX_SHARDS.toString(16)}.json`, "not a shard\n");
    await commitRecord("One.");
    expect(text(`.bardo/index/${INDEX_SHARDS.toString(16)}.json`)).toBe(
      "not a shard\n",
    );
  });

  it("says the campaign folder cannot be resolved once it is gone", async () => {
    const s = await open();
    rmSync(dir, { recursive: true });
    const e = await fail(s.writeAtomic("story/x.md", "x"));
    expect(e).toMatchObject({
      code: "INTERNAL",
      message: "File system error: The campaign folder cannot be resolved.",
    });
  });
});

describe("second pass: the setup mirror", () => {
  it("is read from the state when the state reads", async () => {
    await commitRecord("One.");
    const st = JSON.parse(text(".bardo/state.json"));
    put(".bardo/state.json", `${JSON.stringify({ ...st, setup: "done" })}\n`);
    const w = await run((await open()).setupWorld);
    expect(w.mirror).toBe("done");
    expect(w.logPhase).toBe("legacy");
  });
});

describe("second pass: state and own files that cannot be read", () => {
  it("is not started over by a missing state while a journal waits to restore it", async () => {
    await commitRecord("One.");
    rmSync(at(".bardo/state.json"));
    put(".bardo/pending.json", "{}");
    expect(await run((await open()).state)).toEqual({
      bardo: 1,
      revision: 0,
      clock: 0,
    });
  });

  it.skipIf(!posix)(
    "leaves a file system failure out of check's own-file problems, which are the refusals only",
    async () => {
      await commitRecord("One.");
      const s = await open();
      const f = failNth("lstatSync", dir, ".bardo/state.json", 1);
      let problems: unknown;
      try {
        problems = await run(s.ownFileProblems);
      } finally {
        f.undo();
      }
      expect(f.state.reached).toBe(true);
      expect(problems).toEqual([]);
    },
  );
});

describe("second pass: reading entities and knowledge exactly", () => {
  it("names every issue of a knowledge file that does not parse, set apart by a comma and a space", async () => {
    put(knowledgePath("wren"), "not a knowledge file\n");
    const e = await fail((await open()).knowledge("wren"));
    expect(e.message).toBe(
      `${knowledgePath("wren")} does not parse (BAD_HEADER, UNKNOWN_LINE).`,
    );
  });

  it("does not read a file of factions/ that is another kind's as the entity named after it", async () => {
    put(
      "factions/mistake.md",
      '---\nbardo: npc\nid: mistake\nname: "M"\nat: square\n---\n',
    );
    expect(await run((await open()).entity("mistake"))).toBeNull();
  });
});

describe("second pass: a torn line a newline closes", () => {
  const stopped = async () => {
    await commitRecord("One.");
    await Effect.runPromise(
      Effect.exit(
        recording(
          await open({ now: () => NOON, fault: dieAt("state") }),
          "Two.",
        ),
      ).pipe(Effect.provide(NodeServices.layer)),
    );
    return {
      journal: JSON.parse(text(".bardo/pending.json")),
      whole: text(".bardo/events.jsonl"),
    };
  };

  it("is not the journal's line cut off: nothing is cut, and the log is refused as torn", async () => {
    const { journal, whole } = await stopped();
    const damaged = `${whole}${journal.event.slice(0, 25)}\n`;
    writeFileSync(at(".bardo/events.jsonl"), damaged);
    const e = await fail((await open()).commit(() => recordAt("x")));
    expect(e).toMatchObject({
      code: "BAD_CAMPAIGN",
      message:
        ".bardo/events.jsonl ends with a torn line (line 2): a command stopped while writing it. Nothing was changed.",
      hint: "Run bardo check --fix to repair it, then run the command again.",
    });
    expect(text(".bardo/events.jsonl")).toBe(damaged);
  });
  it("is no reason to go on with a journal whose event line the log already holds whole", async () => {
    await commitRecord("One.");
    await Effect.runPromise(
      Effect.exit(
        recording(
          await open({ now: () => NOON, fault: dieAt("events") }),
          "Two.",
        ),
      ).pipe(Effect.provide(NodeServices.layer)),
    );
    const journal = JSON.parse(text(".bardo/pending.json"));
    writeFileSync(
      at(".bardo/events.jsonl"),
      `${text(".bardo/events.jsonl")}{"v":1,"nonsense`,
    );
    expect(text(".bardo/events.jsonl")).toContain(journal.event);
    const e = await fail((await open()).commit(() => recordAt("x")));
    expect(e.message).toBe(
      ".bardo/events.jsonl ends with a torn line (line 3): a command stopped while writing it. Nothing was changed.",
    );
    expect(existsSync(at(".bardo/pending.json"))).toBe(true);
  });
});

describe("second pass: clearing guards", () => {
  it("takes the lock only when there is a guard to look at", async () => {
    const steps: string[] = [];
    const s = await open({
      fault: (step) => Effect.sync(() => void steps.push(step)),
    });
    expect(await run(s.clearGuards)).toEqual([]);
    expect(steps).toEqual([]);
  });
});

describe("second pass: what a write makes the store read again", () => {
  it("lists a folder, and reads the entities, anew after a file is written in it", async () => {
    const s = await open();
    expect(await run(s.listMarkdown("npcs"))).toEqual([
      "hollis.md",
      "hooded-pilgrim.md",
    ]);
    expect((await run(s.entities)).map.has("miller")).toBe(false);
    await run(s.writeAtomic("npcs/miller.md", NEW_NPC("miller")));
    expect(await run(s.listMarkdown("npcs"))).toEqual([
      "hollis.md",
      "hooded-pilgrim.md",
      "miller.md",
    ]);
    expect((await run(s.entities)).map.get("miller")?.path).toBe(
      "npcs/miller.md",
    );
    await run(s.writeAtomic("story/after.md", "x"));
    expect(await run(s.listMarkdown("npcs"))).toHaveLength(3);
  });

  it("lists a folder anew after a file in it is removed", async () => {
    const s = await open();
    expect(await run(s.listMarkdown("npcs"))).toHaveLength(2);
    await run(s.locked(Effect.void));
    rmSync(at("npcs/hollis.md"));
    expect(await run(s.listMarkdown("npcs"))).toHaveLength(1);
  });
});

describe("second pass: error codes and folders that cannot be made", () => {
  it("names a path it refuses to read as INTERNAL", async () => {
    expect(await fail((await open()).read("../x.md"))).toMatchObject({
      code: "INTERNAL",
      message: "Unsafe path ../x.md.",
    });
  });

  it.skipIf(!mayChmod)(
    "names the folder a write could not make, with the permission hint for a folder",
    async () => {
      chmodSync(dir, 0o555);
      try {
        const e = await fail((await open()).writeAtomic("newfolder/x.md", "x"));
        expect(e).toMatchObject({
          code: "INTERNAL",
          message:
            "newfolder/ cannot be written: Bardo may not write there (permission denied).",
          path: "newfolder/",
        });
      } finally {
        chmodSync(dir, 0o755);
      }
    },
  );
});

describe("second pass: a write or a removal the folder does not allow", () => {
  const WHY = "Bardo may not write there (permission denied)";
  it.skipIf(!mayChmod)(
    "names the file whose temporary copy could not be made, with the file hint",
    async () => {
      chmodSync(at("npcs"), 0o555);
      try {
        const e = await fail((await open()).writeAtomic("npcs/new.md", "x"));
        expect(e).toMatchObject({
          code: "INTERNAL",
          message: `npcs/new.md cannot be written: ${WHY}.`,
          path: "npcs/new.md",
        });
        expect(e.hint).toMatch(/^Give the folder it is in write and search/);
      } finally {
        chmodSync(at("npcs"), 0o755);
      }
    },
  );

  it.skipIf(!mayChmod)(
    "names the file a removal could not take away",
    async () => {
      await commitRecord("One.");
      chmodSync(at("npcs"), 0o555);
      try {
        const s = await open({ now: () => NOON });
        await run(s.entities);
        const e = await fail(
          s.commit(() =>
            addPlan([{ path: "npcs/hollis.md", remove: true } as never]),
          ),
        );
        expect(e).toMatchObject({
          code: "INTERNAL",
          message: `npcs/hollis.md cannot be written: ${WHY}.`,
        });
      } finally {
        chmodSync(at("npcs"), 0o755);
      }
    },
  );
});

describe("second pass: removing what is not there", () => {
  it("is no failure: a removal of a file already gone goes through", async () => {
    const s = await open({ now: () => NOON });
    await run(s.entities);
    const c = await run(
      s.commit(() =>
        addPlan([{ path: "npcs/ghost.md", remove: true } as never]),
      ),
    );
    expect(c.seq).toBe(1);
    expect(existsSync(at("npcs/ghost.md"))).toBe(false);
  });
});

describe("second pass: AGENTS.md behind its modules", () => {
  const guidePlan = (data: Record<string, unknown> = {}) =>
    plan({
      command: "guide",
      summary: "guide",
      output: null,
      data: { action: "write", ...data },
    });
  const modulesPlan = () =>
    plan({
      command: "module",
      summary: "module",
      output: null,
      data: { action: "on" },
      changes: [{ path: "bardo.json", content: text("bardo.json") }],
    });
  const expected = (notes: string) => {
    const c = parseConfig(text("bardo.json"));
    if (!c.ok) throw new Error("bad config");
    const on = modulesOn(c.config);
    return renderGuide(guideBody(c.config.name, on), on, notes);
  };
  /** A guide Bardo wrote for the modules that are on, then given notes with Windows line ends. */
  const currentWithCrlfNotes = async () => {
    rmSync(at("AGENTS.md"));
    await run((await open({ now: () => NOON })).commit(() => guidePlan()));
    const written = text("AGENTS.md");
    expect(written).toBe(expected(""));
    const odd = `${written.replace(/\n/g, "\r\n")}\r\nmine\r\n`;
    writeFileSync(at("AGENTS.md"), odd);
    return odd;
  };
  const readConfigFirst = async () => {
    const s = await open({ now: () => NOON });
    await run(s.read("bardo.json"));
    return s;
  };

  it("bardo guide --write writes the guide again even when it is current, normalising it", async () => {
    await currentWithCrlfNotes();
    const c = await run(
      (await open({ now: () => NOON })).commit(() => guidePlan()),
    );
    expect(c.guide).toEqual({ kept: null, notesKept: true });
    expect(text("AGENTS.md")).toBe(expected("mine"));
  });

  it("a module event whose guide is already current leaves the file as it is", async () => {
    const s0 = await readConfigFirst();
    await run(s0.commit(() => modulesPlan()));
    const odd = await currentWithCrlfNotes();
    const s = await readConfigFirst();
    const c = await run(s.commit(() => modulesPlan()));
    expect(c).not.toHaveProperty("guide");
    expect(text("AGENTS.md")).toBe(odd);
  });

  it("leaves a guide that is behind its modules alone after an event that writes no file", async () => {
    await run((await open({ now: () => NOON })).commit(() => guidePlan()));
    const behind = text("AGENTS.md");
    const cfg = JSON.parse(text("bardo.json"));
    put(
      "bardo.json",
      `${JSON.stringify({ ...cfg, modules: ["world"] }, null, 2)}\n`,
    );
    expect(expected("")).not.toBe(behind);
    const c = await run(
      (await open({ now: () => NOON })).commit(() =>
        plan({
          command: "pause",
          summary: "pause",
          output: null,
          data: { action: "pause" },
        }),
      ),
    );
    expect(c).not.toHaveProperty("guide");
    expect(text("AGENTS.md")).toBe(behind);
  });

  it("an event that writes bardo.json but is no module switch never forces a hand-edited guide", async () => {
    put("AGENTS.md", "# edited\n");
    for (const data of [{}, { force: true }]) {
      const s = await readConfigFirst();
      const cfg = JSON.parse(text("bardo.json"));
      const c = await run(
        s.commit(() =>
          addPlan(
            [
              {
                path: "bardo.json",
                content: `${JSON.stringify({ ...cfg, name: `Renamed${JSON.stringify(data).length}` }, null, 2)}\n`,
              },
            ],
            { data: data as never },
          ),
        ),
      );
      expect(c.plan.warnings.map((w) => w.code)).toEqual(["GUIDE_EDITED"]);
      expect(text("AGENTS.md")).toBe("# edited\n");
    }
  });

  it("check --fix writes a guide that is behind its modules, keeping the notes, and says nothing was kept", async () => {
    await run((await open({ now: () => NOON })).commit(() => guidePlan()));
    const cfg = JSON.parse(text("bardo.json"));
    put(
      "bardo.json",
      `${JSON.stringify({ ...cfg, modules: ["world"] }, null, 2)}\n`,
    );
    writeFileSync(at("AGENTS.md"), `${text("AGENTS.md")}\nmine\n`);
    const r = await run((await open({ now: () => NOON })).repairGuide);
    expect(r).toEqual({ kept: null, notesKept: true });
    expect(text("AGENTS.md")).toBe(expected("mine"));
  });

  it("check --fix leaves a current guide as it is", async () => {
    const odd = await currentWithCrlfNotes();
    const r = await run((await open({ now: () => NOON })).repairGuide);
    expect(r).toBeNull();
    expect(text("AGENTS.md")).toBe(odd);
  });

  it("check --fix leaves a hand-edited guide as it is and warns", async () => {
    put("AGENTS.md", "# edited\n");
    const r = await run((await open({ now: () => NOON })).repairGuide);
    expect(r).toMatchObject({ code: "GUIDE_EDITED", path: "AGENTS.md" });
    expect(text("AGENTS.md")).toBe("# edited\n");
  });
});

describe("second pass: what an event's sights are decided from", () => {
  const lastEvent = () => events().at(-1);
  const partyLine = () => lastEvent().sights.by[":party"].line as string;

  it("shows a name the party has learned and tokenises one it has not", async () => {
    expect((await bardoIn(dir, "record", "Sister Ide waits.")).code).toBe(0);
    expect(partyLine()).toMatch(
      /^\uE000hooded-pilgrim~[0-9a-f]{16}\uE001 waits\.$/,
    );
    expect(
      (
        await bardoIn(
          dir,
          "learn",
          "wren",
          "her name is Ide",
          "--name",
          "hooded-pilgrim",
        )
      ).code,
    ).toBe(0);
    expect((await bardoIn(dir, "record", "Sister Ide nods.")).code).toBe(0);
    expect(partyLine()).toBe("Sister Ide nods.");
    expect(lastEvent().sights.by.tamsin.line).toMatch(
      /^\uE000hooded-pilgrim~[0-9a-f]{16}\uE001 nods\.$/,
    );
  });

  it("sees an undo as the event it undid, which is in the events it is decided among", async () => {
    expect((await bardoIn(dir, "record", "A beat.")).code).toBe(0);
    expect((await bardoIn(dir, "undo", "--gm")).code).toBe(0);
    expect(lastEvent().command).toBe("undo");
    expect(lastEvent().sights.by[":party"]).toEqual({
      command: "undo",
      line: "Undid event 1: A beat.",
      names: [],
      rolls: [],
      undoes: 1,
      bookkeeping: true,
    });
  });

  it("puts people where their routine, read through the campaign's own calendar, has them", async () => {
    put(
      "rules/world/calendar.md",
      text("rules/world/calendar.md").replace(
        /## Weekdays\n(- .+\n)+/,
        "## Weekdays\n- Aday\n- Bday\n- Cday\n- Dday\n",
      ),
    );
    expect(
      (
        await bardoIn(
          dir,
          "world",
          "routine",
          "hollis",
          "--home",
          "lantern-inn",
          "--slot",
          "00:00-23:00 ford Aday, Bday, Cday, Dday",
        )
      ).code,
    ).toBe(0);
    // named a witness, but where the routine puts him he is not with the party
    expect(
      (await bardoIn(dir, "record", "Hollis nods.", "--who", "wren,hollis"))
        .code,
    ).toBe(0);
    expect(
      lastEvent().sights.by[":party"].names.map((n: { id: string }) => n.id),
    ).toEqual(["wren"]);
  });
});

describe("second pass: a stopped commit and a torn log", () => {
  const stoppedAfterEvents = async () => {
    await commitRecord("One.");
    const s = await open({ now: () => NOON, fault: dieAt("events") });
    const crashed = await Effect.runPromise(
      Effect.exit(
        Effect.gen(function* () {
          return yield* s.commit(() =>
            recordReading(s, "Two.").pipe(
              Effect.map((p) => ({ ...p, voids: ["r1"] })),
            ),
          );
        }),
      ).pipe(Effect.provide(NodeServices.layer)),
    );
    expect(crashed._tag).toBe("Failure");
    return JSON.parse(text(".bardo/pending.json"));
  };

  it("finishes over a torn start of the journal's dice line", async () => {
    const journal = await stoppedAfterEvents();
    expect(journal.dice).toHaveLength(1);
    const line = journal.dice[0] as string;
    put(".bardo/dice.jsonl", line.slice(0, 20));
    const c = await run(recording(await open({ now: () => NOON }), "Three."));
    expect(c.seq).toBe(3);
    expect(text(".bardo/dice.jsonl").split("\n")[0]).toBe(line);
    expect(existsSync(at(".bardo/pending.json"))).toBe(false);
  });

  it("check --fix archives a torn start of the journal's line, then finishes the journal", async () => {
    await commitRecord("One.");
    await Effect.runPromise(
      Effect.exit(
        recording(
          await open({ now: () => NOON, fault: dieAt("state") }),
          "Two.",
        ),
      ).pipe(Effect.provide(NodeServices.layer)),
    );
    const journal = JSON.parse(text(".bardo/pending.json"));
    const torn = journal.event.slice(0, 25);
    put(".bardo/events.jsonl", `${text(".bardo/events.jsonl")}${torn}`);
    const stamp = NOON.toISOString().replace(/[:.]/g, "-");
    const r = await run(
      (await open({ now: () => NOON })).commitRepairing(repairPlan),
    );
    expect(r.repaired).toEqual([
      {
        path: ".bardo/events.jsonl",
        line: 2,
        archive: `.bardo/damaged/${stamp}-events.jsonl`,
      },
    ]);
    expect(text(`.bardo/damaged/${stamp}-events.jsonl`)).toBe(torn);
    expect(existsSync(at(".bardo/pending.json"))).toBe(false);
    expect(events().map((e) => [e.seq, e.command])).toEqual([
      [1, "record"],
      [2, "record"],
      [3, "repair"],
    ]);
  });
});
