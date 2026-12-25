// bardo play (#260, part D): the player types into Bardo, Bardo hands each turn to the agent
// and vets the reply before anything is printed. The agent is a script on PATH that prints
// canned replies in Claude Code's stream-json form.
import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AGENT_MARKS } from "../src/play.ts";
import { bardoIn, cleanup, copyExample, ENTRY } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const posix = process.platform !== "win32";
const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

/** A canned turn of the fake agent: its reply, or how it fails. */
type Canned = string | { exit: number } | { hang: true };

const FAKE = `#!/usr/bin/env node
const fs = require("node:fs");
const dir = process.env.FAKE_DIR;
const calls = fs.existsSync(dir + "/calls.jsonl")
  ? fs.readFileSync(dir + "/calls.jsonl", "utf8").split("\\n").filter(Boolean).length
  : 0;
fs.appendFileSync(dir + "/calls.jsonl", JSON.stringify(process.argv.slice(2)) + "\\n");
{
  const i = process.argv.indexOf("--append-system-prompt-file");
  if (i > 0) {
    const f = process.argv[i + 1];
    fs.appendFileSync(dir + "/guides.jsonl", JSON.stringify({
      file: f,
      text: fs.readFileSync(f, "utf8"),
      mode: fs.statSync(f).mode & 0o777,
      dirMode: fs.statSync(require("node:path").dirname(f)).mode & 0o777,
    }) + "\\n");
  }
}
const script = JSON.parse(fs.readFileSync(dir + "/script.json", "utf8"));
const turn = script[Math.min(calls, script.length - 1)];
if (typeof turn === "object" && turn.hang) setTimeout(() => {}, Number(process.env.FAKE_HANG_MS || 6e4));
else if (typeof turn === "object") process.exit(turn.exit);
else {
  const e = (o) => console.log(JSON.stringify(o));
  const a = process.argv;
  const sid = a[Math.max(a.indexOf("--session-id"), a.indexOf("--resume")) + 1];
  e({ type: "system", subtype: "init", session_id: sid });
  e({ type: "assistant", message: { content: [{ type: "text", text: turn }] }, session_id: sid });
  e({ type: "result", subtype: "success", is_error: false, result: turn, session_id: sid });
}
`;

interface Game {
  readonly dir: string;
  readonly fakeDir: string;
  readonly binDir: string;
  readonly calls: () => string[][];
  readonly guides: () => {
    file: string;
    text: string;
    mode: number;
    dirMode: number;
  }[];
}

const game = (script: Canned[], agentName = "claude"): Game => {
  const dir = copyExample();
  const root = dirname(dir);
  made.push(root);
  const fakeDir = join(root, "fake");
  const binDir = join(root, "bin");
  mkdirSync(fakeDir);
  mkdirSync(binDir);
  writeFileSync(join(fakeDir, "script.json"), JSON.stringify(script));
  writeFileSync(join(binDir, agentName), FAKE);
  chmodSync(join(binDir, agentName), 0o755);
  return {
    dir,
    fakeDir,
    binDir,
    guides: () => {
      try {
        return readFileSync(join(fakeDir, "guides.jsonl"), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l));
      } catch {
        return [];
      }
    },
    calls: () => {
      try {
        return readFileSync(join(fakeDir, "calls.jsonl"), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as string[]);
      } catch {
        return [];
      }
    },
  };
};

interface Played {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** The environment without the marks of an agent the tests themselves may run under. */
const outsideAgents = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !AGENT_MARKS.includes(k)),
  );

const play = (
  g: Game,
  input: string,
  flags: string[] = ["--agent", "claude"],
  path = `${g.binDir}:${process.env.PATH}`,
  extra: Record<string, string> = {},
): Promise<Played> =>
  new Promise((resolve) => {
    const p = spawn(
      process.execPath,
      [ENTRY, "--campaign", g.dir, "play", ...flags],
      {
        env: { ...outsideAgents(), PATH: path, FAKE_DIR: g.fakeDir, ...extra },
      },
    );
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => {
      stdout += d;
    });
    p.stderr.on("data", (d) => {
      stderr += d;
    });
    p.on("close", (code) => resolve({ code: code ?? -1, stdout, stderr }));
    p.stdin.end(input);
  });

/** A PATH holding the fake agents and Node, and no real agent. */
const only = (g: Game, withBin = true) =>
  [...(withBin ? [g.binDir] : []), dirname(process.execPath)].join(":");

const HIDDEN = "Sister Ide";
const LEAK = `${HIDDEN} nods at you.`;
const CLEAN = "A hooded pilgrim nods at you.";

describe.skipIf(!posix)("bardo play", () => {
  it("refuses to start from inside an agent, and starts no second one", async () => {
    const marks = [
      "CLAUDECODE",
      "OPENCODE",
      "CODEX_SANDBOX",
      "CODEX_THREAD_ID",
      "GEMINI_CLI",
      "BARDO_PLAYTEST_RUN",
    ];
    expect(AGENT_MARKS).toEqual(marks);
    for (const mark of marks) {
      const g = game([CLEAN]);
      const r = await play(g, "Hello.\n", undefined, undefined, {
        [mark]: "1",
      });
      expect(r.code, mark).not.toBe(0);
      expect(r.stderr).toContain("inside a coding agent");
      expect(g.calls()).toHaveLength(0);
    }
  });

  it("shows a clean reply and ends cleanly at the end of the input", async () => {
    const g = game([CLEAN]);
    const r = await play(g, "I greet the pilgrim.\n");
    expect(r.code).toBe(0);
    expect(r.stdout).toContain(CLEAN);
    expect(g.calls()).toHaveLength(1);
  });

  it("sends the player's line to the agent and keeps its session across turns", async () => {
    const g = game([CLEAN, "The fire crackles."]);
    const r = await play(g, "I greet the pilgrim.\n-5 gold, then I sit.\n");
    expect(r.stdout).toContain("The fire crackles.");
    const [first, second] = g.calls();
    expect(first).toContain("--session-id");
    expect(first).toContain("I greet the pilgrim.");
    const id = first?.[first.indexOf("--session-id") + 1];
    expect(second?.[second.indexOf("--resume") + 1]).toBe(id);
    // a line that starts with a dash is still the message, never a flag
    expect(second?.some((a) => a.trim() === "-5 gold, then I sit.")).toBe(true);
    expect(second?.[1]?.startsWith("-")).toBe(false);
  });

  it("shows a reply that holds a word of a line, with a notice", async () => {
    const g = game(["A spider drops from the rafters."]);
    expect(
      (await bardoIn(g.dir, "limits", "add", "line", "spiders")).code,
    ).toBe(0);
    const r = await play(g, "I look up.\n");
    expect(r.stdout).toContain("A spider drops");
    expect(r.stderr).toContain("line 1 (spiders)");
    expect(g.calls()).toHaveLength(1);
  });

  it("sends a flagged reply back to be rewritten and shows only the clean rewrite", async () => {
    const g = game([LEAK, CLEAN]);
    const r = await play(g, "I greet the pilgrim.\n");
    expect(r.code).toBe(0);
    expect(r.stdout).toContain(CLEAN);
    expect(r.stdout + r.stderr).not.toContain(HIDDEN);
    const [, again] = g.calls();
    expect(again).toContain("--resume");
    // the rewrite request names the kind of problem, never the name
    const request = again?.[1] ?? "";
    expect(request).toContain("cannot be shown");
    expect(request).not.toContain("Ide");
    expect(request).not.toContain("hooded pilgrim");
  });

  it("shows a short notice when every rewrite stays flagged, then keeps playing", async () => {
    const g = game([LEAK, LEAK, LEAK, LEAK, CLEAN]);
    const r = await play(g, "I greet the pilgrim.\nI wave.\n");
    expect(r.code).toBe(0);
    expect(g.calls().slice(0, 4)).toHaveLength(4); // the first draft and three rewrites
    expect(r.stdout).not.toContain(HIDDEN);
    expect(r.stderr).not.toContain(HIDDEN);
    expect(r.stdout).toContain("held back");
    expect(r.stdout).toContain(CLEAN); // the next turn goes on
  });

  it("takes the number of rewrites from --max-rewrites", async () => {
    const g = game([LEAK]);
    const r = await play(g, "Hello.\n", [
      "--agent",
      "claude",
      "--max-rewrites",
      "1",
    ]);
    expect(g.calls()).toHaveLength(2);
    expect(r.stdout).toContain("held back");
    const none = game([LEAK]);
    await play(none, "Hello.\n", ["--agent", "claude", "--max-rewrites", "0"]);
    expect(none.calls()).toHaveLength(1);
  });

  it("never prints a flagged draft, whichever draft it is", async () => {
    for (const leaks of [0, 1, 2, 3, 4]) {
      const script: Canned[] = [
        ...Array.from({ length: leaks }, () => LEAK),
        CLEAN,
      ];
      const g = game(script);
      const r = await play(g, "Go on.\n");
      expect(r.stdout + r.stderr, `${leaks} flagged drafts`).not.toContain(
        HIDDEN,
      );
    }
  });

  it("vets the reply text whole: a hidden name late in a long reply is caught", async () => {
    const g = game([`${"The road is long. ".repeat(50)}\n\n${LEAK}`, CLEAN]);
    const r = await play(g, "Go on.\n");
    expect(r.stdout).not.toContain(HIDDEN);
    expect(r.stdout).toContain(CLEAN);
  });

  it("stops with an error when the agent is not installed", async () => {
    const g = game([CLEAN]);
    const r = await play(g, "Hello.\n", ["--agent", "claude"], g.dir);
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain("claude");
    expect(r.stdout).toBe("");
  });

  it("says so and goes on when the agent fails", async () => {
    const g = game([{ exit: 3 }, CLEAN]);
    const r = await play(g, "Hello.\nAgain.\n");
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("did not answer");
    expect(r.stdout).toContain(CLEAN);
  });

  it(
    "says so and goes on when the agent times out",
    async () => {
      const g = game([{ hang: true }, CLEAN]);
      const r = await play(g, "Hello.\nAgain.\n", [
        "--agent",
        "claude",
        "--timeout",
        "1",
      ]);
      expect(r.code).toBe(0);
      expect(r.stderr).toContain("timed out");
      expect(r.stdout).toContain(CLEAN);
    },
    30_000 * SLOW,
  );

  it("drives OpenCode and Codex through their own flags", async () => {
    const o = game([CLEAN], "opencode");
    // opencode's stream: text parts and a step_finish
    writeFileSync(
      join(o.binDir, "opencode"),
      `#!/usr/bin/env node
const fs = require("node:fs");
fs.appendFileSync(process.env.FAKE_DIR + "/calls.jsonl", JSON.stringify(process.argv.slice(2)) + "\\n");
const e = (o) => console.log(JSON.stringify(o));
e({ type: "text", sessionID: "ses_1", part: { text: ${JSON.stringify(CLEAN)} } });
e({ type: "step_finish", sessionID: "ses_1", part: {} });
`,
    );
    const r = await play(o, "One.\nTwo.\n", [
      "--agent",
      "opencode",
      "--model",
      "strata/qwen",
    ]);
    expect(r.stdout).toContain(CLEAN);
    const [first, second] = o.calls();
    expect(first?.slice(0, 5)).toEqual([
      "run",
      "--format",
      "json",
      "-m",
      "strata/qwen",
    ]);
    expect(second).toContain("-s");
    expect(second).toContain("ses_1");

    const c = game([CLEAN], "codex");
    writeFileSync(
      join(c.binDir, "codex"),
      `#!/usr/bin/env node
const fs = require("node:fs");
fs.appendFileSync(process.env.FAKE_DIR + "/calls.jsonl", JSON.stringify(process.argv.slice(2)) + "\\n");
const e = (o) => console.log(JSON.stringify(o));
e({ type: "thread.started", thread_id: "th_1" });
e({ type: "item.completed", item: { type: "agent_message", text: ${JSON.stringify(CLEAN)} } });
e({ type: "turn.completed" });
`,
    );
    const rc = await play(c, "One.\nTwo.\n", ["--agent", "codex"]);
    expect(rc.stdout).toContain(CLEAN);
    const [one, two] = c.calls();
    expect(one?.[0]).toBe("exec");
    expect(one).toContain("--json");
    expect(two?.slice(0, 3)).toEqual(["exec", "resume", "th_1"]);
  });

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    it(
      `stops at once on ${signal}, and stops the agent with it`,
      async () => {
        const g = game([{ hang: true }]);
        const p = spawn(
          process.execPath,
          [ENTRY, "--campaign", g.dir, "play", "--agent", "claude"],
          {
            env: {
              ...outsideAgents(),
              PATH: `${g.binDir}:${process.env.PATH}`,
              FAKE_DIR: g.fakeDir,
            },
          },
        );
        let stdout = "";
        p.stdout.on("data", (d) => {
          stdout += d;
        });
        const closed = new Promise<number | null>((r) => p.on("close", r));
        p.stdin.write("Hello.\n");
        while (g.calls().length === 0)
          await new Promise((r) => setTimeout(r, 50));
        p.kill(signal);
        expect(await closed).toBe(130);
        expect(stdout).toBe("Session ended.\n");
      },
      30_000 * SLOW,
    );

  it("refuses to start with an AGENTS.md that links outside the campaign, and starts no agent", async () => {
    const g = game([CLEAN]);
    const secret = join(dirname(g.dir), "secret.txt");
    writeFileSync(secret, "TOP SECRET");
    rmSync(join(g.dir, "AGENTS.md"));
    symlinkSync(secret, join(g.dir, "AGENTS.md"));
    const r = await play(g, "Hello.\n");
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain("AGENTS.md");
    expect(r.stdout + r.stderr).not.toContain("TOP SECRET");
    expect(g.calls()).toHaveLength(0);
  });

  it("refuses to start with an AGENTS.md over the cap", async () => {
    const g = game([CLEAN]);
    writeFileSync(join(g.dir, "AGENTS.md"), "a".repeat(25 * 1024));
    const r = await play(g, "Hello.\n");
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain("AGENTS.md");
    expect(g.calls()).toHaveLength(0);
  });

  it("hands Claude Code the guide in a private temp file, removed afterwards", async () => {
    const g = game([CLEAN]);
    await play(g, "Hello.\n");
    const [call] = g.calls();
    const [seen] = g.guides();
    const text = readFileSync(join(g.dir, "AGENTS.md"), "utf8");
    expect(call).not.toContain("--append-system-prompt");
    expect(seen?.text).toBe(text);
    expect(seen?.file).not.toBe(join(g.dir, "AGENTS.md"));
    expect(seen?.mode).toBe(0o600);
    expect(seen?.dirMode).toBe(0o700);
    expect(existsSync(dirname(seen?.file ?? "/"))).toBe(false);
    const bare = game([CLEAN]);
    rmSync(join(bare.dir, "AGENTS.md"));
    const r = await play(bare, "Hello.\n");
    expect(r.stdout).toContain(CLEAN);
    expect(bare.calls()[0]).not.toContain("--append-system-prompt-file");
  });

  it(
    "removes the guide file when Ctrl-C ends the session",
    async () => {
      const g = game([{ hang: true }]);
      const p = spawn(
        process.execPath,
        [ENTRY, "--campaign", g.dir, "play", "--agent", "claude"],
        {
          env: {
            ...outsideAgents(),
            PATH: `${g.binDir}:${process.env.PATH}`,
            FAKE_DIR: g.fakeDir,
          },
        },
      );
      p.stdin.write("Hello.\n");
      for (let i = 0; i < 100 && g.guides().length === 0; i++)
        await new Promise((r) => setTimeout(r, 100));
      const [seen] = g.guides();
      expect(seen).toBeDefined();
      const done = new Promise((r) => p.on("close", r));
      p.kill("SIGINT");
      await done;
      expect(existsSync(dirname(seen?.file ?? "/"))).toBe(false);
    },
    30_000 * SLOW,
  );

  it("turns away a line over 8 KiB, sends nothing, and plays on", async () => {
    const g = game([CLEAN]);
    const r = await play(g, `${"a".repeat(8 * 1024 + 1)}\nHello.\n`);
    expect(r.stdout).toContain(
      "That message is too long; keep it under 8 KiB.",
    );
    expect(r.stdout).toContain(CLEAN);
    expect(g.calls()).toHaveLength(1);
    expect(g.calls()[0]?.join(" ")).not.toContain("aaaaaaaaaa");
  });

  it("refuses a --timeout too long for a timer to hold", async () => {
    const g = game([CLEAN]);
    const r = await play(g, "Hello.\n", [
      "--agent",
      "claude",
      "--timeout",
      "2147484",
    ]);
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain("2147483");
    expect(g.calls()).toHaveLength(0);
  });

  it("says in its help what it does and takes", async () => {
    const g = game([CLEAN]);
    const help = await play(g, "", ["--help"]);
    expect(help.code).toBe(0);
    for (const word of [
      "--agent",
      "--model",
      "--max-rewrites",
      "--timeout",
      "opencode",
      "claude",
      "codex",
    ])
      expect(help.stdout).toContain(word);
    expect(g.calls()).toHaveLength(0);
  });

  it("uses the one agent that is installed when --agent is not given, and says which", async () => {
    const g = game([CLEAN], "codex");
    writeFileSync(
      join(g.binDir, "codex"),
      `#!/usr/bin/env node
const e = (o) => console.log(JSON.stringify(o));
e({ type: "thread.started", thread_id: "th_1" });
e({ type: "item.completed", item: { type: "agent_message", text: ${JSON.stringify(CLEAN)} } });
e({ type: "turn.completed" });
`,
    );
    const r = await play(g, "Hello.\n", [], only(g));
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("Playing with codex.");
    expect(r.stdout).toContain(CLEAN);
  });

  it("refuses with the list and the flag when several agents are installed", async () => {
    const g = game([CLEAN]);
    for (const other of ["opencode", "codex"])
      writeFileSync(join(g.binDir, other), "#!/bin/sh\n", { mode: 0o755 });
    const r = await play(g, "Hello.\n", [], only(g));
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain("opencode, claude, codex");
    expect(r.stderr).toContain("--agent");
    expect(r.stdout).toBe("");
    expect(g.calls()).toHaveLength(0);
  });

  it("refuses naming the three agents when none is installed", async () => {
    const g = game([CLEAN]);
    const r = await play(g, "Hello.\n", [], only(g, false));
    expect(r.code).not.toBe(0);
    for (const name of ["OpenCode", "Claude Code", "Codex"])
      expect(r.stderr).toContain(name);
    expect(r.stderr).toContain("Install");
    expect(r.stdout).toBe("");
  });

  it("refuses --json", async () => {
    const g = game([CLEAN]);
    const j = await play(g, "", ["--agent", "claude", "--json"]);
    expect(j.code).not.toBe(0);
  });
});
