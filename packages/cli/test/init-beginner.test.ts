import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SETTINGS_FILES } from "../src/agentSettings.ts";
import { chooseName } from "../src/campaignName.ts";
import {
  bardoBin,
  bardoIn,
  cleanup,
  ENTRY,
  snapshot,
  spawnBounded,
  tempDir,
} from "./helpers.ts";
import { SLOW } from "./slow.ts";

const dirs: string[] = [];
const fresh = () => {
  const d = tempDir("init-beginner-");
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) cleanup(d);
});

const file = (name: string) => {
  const f = SETTINGS_FILES.find((s) => s.path === name);
  if (f === undefined) throw new Error(name);
  return f;
};
const CLAUDE = file(".claude/settings.json");
const GEMINI = file(".gemini/settings.json");

describe("the agent settings bardo init writes", () => {
  it("writes the two files, each holding only the bardo rule", () => {
    expect(SETTINGS_FILES.map((f) => f.path)).toEqual([
      ".claude/settings.json",
      ".gemini/settings.json",
    ]);
    expect(CLAUDE.make(null)).toBe(
      '{\n  "permissions": {\n    "allow": [\n      "Bash(bardo *)"\n    ]\n  }\n}\n',
    );
    expect(GEMINI.make(null)).toBe(
      '{\n  "tools": {\n    "allowed": [\n      "run_shell_command(bardo)"\n    ]\n  }\n}\n',
    );
  });

  it("allows nothing broader than bardo", () => {
    for (const f of SETTINGS_FILES) {
      const text = f.make(null);
      expect(text).not.toBe("has");
      expect(text).not.toBe("left");
      const allows =
        String(text).match(/Bash\([^)]*\)|run_shell_command\([^)]*\)/g) ?? [];
      expect(allows.length).toBe(1);
      expect(allows[0]).toMatch(/bardo/);
      expect(String(text)).not.toMatch(
        /"\*"|Bash\(\*\)|Bash"|WebFetch|Edit|Write/,
      );
    }
  });

  it("merges into an existing file and keeps what is there", () => {
    const before = JSON.stringify({
      model: "x",
      permissions: { allow: ["Bash(git status)"], deny: ["Bash(rm *)"] },
    });
    const merged = JSON.parse(String(CLAUDE.make(before)));
    expect(merged).toEqual({
      model: "x",
      permissions: {
        allow: ["Bash(git status)", "Bash(bardo *)"],
        deny: ["Bash(rm *)"],
      },
    });
    expect(String(CLAUDE.make(before))).toMatch(/^\{\n {2}"model"/);
    expect(String(CLAUDE.make(before)).endsWith("}\n")).toBe(true);
    const gem = JSON.parse(String(GEMINI.make('{"theme":"dark"}')));
    expect(gem).toEqual({
      theme: "dark",
      tools: { allowed: ["run_shell_command(bardo)"] },
    });
  });

  it("leaves a file it cannot merge into, and one that has the rule", () => {
    expect(CLAUDE.make("{ // comment\n}")).toBe("left");
    expect(CLAUDE.make("[]")).toBe("left");
    expect(CLAUDE.make('{"permissions":[]}')).toBe("left");
    expect(CLAUDE.make('{"permissions":{"allow":"Bash"}}')).toBe("left");
    expect(CLAUDE.make('{"permissions":{"allow":["Bash(bardo *)"]}}')).toBe(
      "has",
    );
  });
});

describe("bardo init writes them", () => {
  it("makes exactly those files and says so in one line", async () => {
    const dir = join(fresh(), "camp");
    const r = await bardoIn(dir, "init", "--json");
    expect(r.code).toBe(0);
    expect(
      (r.json as unknown as { data: { allowed: string[] } }).data.allowed,
    ).toEqual(SETTINGS_FILES.map((f) => f.path));
    for (const f of SETTINGS_FILES)
      expect(readFileSync(join(dir, f.path), "utf8")).toBe(f.make(null));
    const text = await bardoIn(join(fresh(), "t"), "init");
    expect(
      text.stdout
        .split("\n")
        .filter((l) => l.startsWith("Bardo commands (and nothing else)")),
    ).toHaveLength(1);
  });

  it("keeps a settings file it cannot read and still makes the campaign", () => {
    const dir = fresh();
    const outside = fresh();
    writeFileSync(join(outside, "elsewhere.json"), "{}");
    mkdirSync(join(dir, ".claude"));
    symlinkSync(
      join(outside, "elsewhere.json"),
      join(dir, ".claude", "settings.json"),
    );
    const r = bardoBin(dir, ["init", "--here", "--json"]);
    expect(r.code).toBe(0);
    expect(existsSync(join(dir, "bardo.json"))).toBe(true);
    expect(readFileSync(join(outside, "elsewhere.json"), "utf8")).toBe("{}");
    expect(JSON.stringify(r.json)).toContain(
      ".claude/settings.json was kept: it links outside the campaign folder.",
    );
    expect(readFileSync(join(dir, ".gemini", "settings.json"), "utf8")).toBe(
      GEMINI.make(null),
    );
  });

  it("names a fixed reason for each file it keeps", () => {
    const big = fresh();
    mkdirSync(join(big, ".claude"));
    writeFileSync(
      join(big, ".claude", "settings.json"),
      "x".repeat(17 * 1024 * 1024),
    );
    const bigRun = bardoBin(big, ["init", "--here", "--json"]);
    expect(bigRun.code).toBe(0);
    expect(JSON.stringify(bigRun.json)).toContain(
      ".claude/settings.json was kept: it is too large.",
    );
    const folder = fresh();
    mkdirSync(join(folder, ".claude", "settings.json"), { recursive: true });
    const folderRun = bardoBin(folder, ["init", "--here", "--json"]);
    expect(folderRun.code).toBe(0);
    expect(JSON.stringify(folderRun.json)).toContain(
      ".claude/settings.json was kept: it is not a regular file.",
    );
    for (const run of [bigRun, folderRun])
      expect(JSON.stringify(run.json)).not.toMatch(/ENOENT|EISDIR|errno/);
  });

  it("merges into a settings file already in the folder (--here)", async () => {
    const dir = fresh();
    mkdirSync(join(dir, ".claude"));
    writeFileSync(
      join(dir, ".claude", "settings.json"),
      '{"permissions":{"allow":["Bash(git status)"]}}',
    );
    mkdirSync(join(dir, ".gemini"));
    writeFileSync(join(dir, ".gemini", "settings.json"), "{ // mine\n}");
    const r = await bardoIn(dir, "init", "--here", "--json");
    expect(r.code).toBe(0);
    expect(
      JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8")),
    ).toEqual({
      permissions: { allow: ["Bash(git status)", "Bash(bardo *)"] },
    });
    expect(readFileSync(join(dir, ".gemini", "settings.json"), "utf8")).toBe(
      "{ // mine\n}",
    );
    const warned = JSON.stringify(r.json);
    expect(warned).toContain(
      ".gemini/settings.json was kept: it is not plain JSON that Bardo can add a rule to.",
    );
    expect(
      (r.json as unknown as { data: { allowed: string[] } }).data.allowed,
    ).not.toContain(".gemini/settings.json");
  });
});

describe("bardo init with no arguments", () => {
  it("asks again once for an empty answer, then stops", async () => {
    const asked: string[] = [];
    const answers = ["", "  "];
    const got = await chooseName(async (q) => {
      asked.push(q);
      return answers.shift() ?? null;
    });
    expect(got).toBeNull();
    expect(asked).toEqual([
      "What's your campaign called? ",
      "What's your campaign called? ",
    ]);
  });

  it("makes the folder from the name with the slug the ids use", async () => {
    expect(await chooseName(async () => "  The Lost Bell  ")).toEqual({
      name: "The Lost Bell",
      slug: "the-lost-bell",
    });
    const second = ["", "Søren's Keep"];
    expect(await chooseName(async () => second.shift() ?? null)).toEqual({
      name: "Søren's Keep",
      slug: "soren-s-keep",
    });
  });

  it("stops at Ctrl-C or the end of input", async () => {
    expect(await chooseName(async () => null)).toBeNull();
  });

  it("refuses a name nothing can be made of", async () => {
    expect(await chooseName(async () => "!!!")).toBeNull();
  });

  it("keeps today's error without a terminal", () => {
    const cwd = fresh();
    writeFileSync(join(cwd, "a-file"), "x");
    const r = spawnBounded(process.execPath, [ENTRY, "init"], {
      cwd,
      input: "The Lost Bell\n",
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(
      "is not empty, and bardo init makes a campaign in a new or empty folder",
    );
    expect(existsSync(join(cwd, "the-lost-bell"))).toBe(false);
  });

  const hasScript = spawnBounded("script", ["--version"]).status === 0;
  it.skipIf(!hasScript)(
    "asks at a terminal, makes the folder and says the next step",
    () => {
      const cwd = fresh();
      const r = spawnBounded(
        "script",
        ["-qec", `${process.execPath} ${ENTRY} init`, "/dev/null"],
        { cwd, input: "The Lost Bell\n" },
      );
      expect(r.stdout).toContain("What's your campaign called?");
      expect(r.stdout).toContain(
        "Next: open the folder the-lost-bell with your agent and ask it to be your Game Master.",
      );
      expect(existsSync(join(cwd, "the-lost-bell", "bardo.json"))).toBe(true);
      const again = spawnBounded(
        "script",
        ["-qec", `${process.execPath} ${ENTRY} init`, "/dev/null"],
        { cwd, input: "The Lost Bell\n" },
      );
      expect(again.stdout).toContain("already holds bardo.json");
    },
  );

  const ask = (cwd: string, input: string) =>
    spawnBounded(
      "script",
      ["-eqc", `${process.execPath} ${ENTRY} init`, "/dev/null"],
      { cwd, input },
    );

  it.skipIf(!hasScript)(
    "finishes an init that stopped before any file, as a named init does",
    () => {
      const cwd = fresh();
      mkdirSync(join(cwd, "the-lost-bell", ".bardo"), { recursive: true });
      const r = ask(cwd, "The Lost Bell\n");
      expect(r.stdout).toContain("Created campaign");
      expect(existsSync(join(cwd, "the-lost-bell", "bardo.json"))).toBe(true);
    },
  );

  it.skipIf(!hasScript)(
    "answers a part-way init as a named init does, and refuses a finished one",
    () => {
      const cwd = fresh();
      mkdirSync(join(cwd, "the-lost-bell", ".bardo"), { recursive: true });
      mkdirSync(join(cwd, "the-lost-bell", "npcs"));
      const named = bardoBin(join(cwd, "the-lost-bell"), ["init"]);
      const r = ask(cwd, "The Lost Bell\n");
      expect(named.stderr).toContain("INIT_STOPPED");
      expect(r.stdout).toContain("INIT_STOPPED");
      const done = fresh();
      expect(bardoBin(join(done, "the-lost-bell"), ["init"]).code).toBe(0);
      const before = snapshot(join(done, "the-lost-bell"), false);
      const again = ask(done, "The Lost Bell\n");
      expect(again.status).toBe(
        bardoBin(join(done, "the-lost-bell"), ["init"]).code,
      );
      expect(again.status).not.toBe(0);
      expect(again.stdout).toContain("already holds bardo.json");
      expect(snapshot(join(done, "the-lost-bell"), false)).toEqual(before);
    },
  );

  /** Runs init at a pty, sends `key` once the prompt is on screen, and gives the exit status and output. */
  const keyAtPrompt = (cwd: string, key: string) =>
    new Promise<{ status: number | null; out: string }>((resolve, reject) => {
      const p = spawn(
        "script",
        ["-eqc", `${process.execPath} ${ENTRY} init`, "/dev/null"],
        { cwd },
      );
      let out = "";
      let sent = false;
      const timer = setTimeout(() => {
        p.kill();
        reject(new Error(`no prompt: ${out}`));
      }, 20_000 * SLOW);
      p.stdout.on("data", (d) => {
        out += d;
        if (!sent && out.includes("What's your campaign called?")) {
          sent = true;
          p.stdin.write(key);
        }
      });
      p.on("close", (status) => {
        clearTimeout(timer);
        resolve({ status, out });
      });
    });

  it.skipIf(!hasScript)(
    "ends as an interrupt at Ctrl-C, once the prompt is up",
    async () => {
      const cwd = fresh();
      const r = await keyAtPrompt(cwd, "\x03");
      expect(r.status).toBe(130);
      expect(r.out).not.toContain("No campaign name was given");
      expect(readdirSync(cwd)).toEqual([]);
    },
  );

  it.skipIf(!hasScript)(
    "stops cleanly at the end of input, making nothing",
    async () => {
      const cwd = fresh();
      const r = await keyAtPrompt(cwd, "\x04");
      expect(r.status).toBe(1);
      expect(r.out).toContain(
        "USAGE: No campaign name was given. Nothing was created.",
      );
      expect(readdirSync(cwd)).toEqual([]);
    },
  );

  it("keeps a given folder name and --name unchanged", () => {
    const cwd = fresh();
    const r = bardoBin(join(cwd, "x"), ["init", "--name", "Named"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("Next: bardo setup");
  });
});
