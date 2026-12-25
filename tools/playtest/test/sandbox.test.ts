// The bubblewrap sandbox every real agent runs in: the command line for
// each agent (built, not run), the platform guard, and, where bwrap is installed, a real run:
// a write outside the run folder fails, and a detached child that dropped the run's marker
// still dies with the run.
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MARKER, run } from "@bardo/agents";
import { afterAll, describe, expect, it } from "vitest";
import { emptyFile, playRun, REPO } from "../src/run.ts";
import {
  agentHiddenPaths,
  copyTree,
  createStageRoot,
  findBwrap,
  type Hidden,
  hiddenPaths,
  REAL_AGENTS,
  removeStageRoot,
  type Sealed,
  STAGE_PREFIX,
  sandboxed,
  sealedPaths,
  stageState,
  stateDirs,
  sweepStaleStages,
} from "../src/sandbox.ts";

const HOME = "/home/user";
const copies = (agent: "claude" | "opencode") =>
  stateDirs(agent, env).map((to, i) => ({ from: `/stage/${i}`, to }));
const RUN = "/home/user/projects/bardo-cli/private/runs/x-core-10-1";
const env = { PATH: `${RUN}/bin:/usr/bin`, HOME, [MARKER]: RUN };
const inv = {
  cmd: "claude",
  args: ["-p", "hello"],
  cwd: `${RUN}/campaign`,
  env,
};

describe("stateDirs", () => {
  it("names each agent's own login and session folders, and nothing else", () => {
    expect(stateDirs("claude", env)).toEqual([
      `${HOME}/.claude`,
      `${HOME}/.claude.json`,
      `${HOME}/.cache/claude`,
      `${HOME}/.local/state/claude`,
    ]);
    expect(stateDirs("opencode", env)).toEqual([
      `${HOME}/.local/share/opencode`,
      `${HOME}/.cache/opencode`,
      `${HOME}/.config/opencode`,
      `${HOME}/.local/state/opencode`,
    ]);
    // OpenCode follows the XDG base folders
    expect(
      stateDirs("opencode", {
        ...env,
        XDG_DATA_HOME: "/data",
        XDG_CACHE_HOME: "/cache",
        XDG_CONFIG_HOME: "/config",
        XDG_STATE_HOME: "/state",
      }),
    ).toEqual([
      "/data/opencode",
      "/cache/opencode",
      "/config/opencode",
      "/state/opencode",
    ]);
  });
  it("refuses an environment without an absolute HOME", () => {
    expect(() => stateDirs("claude", { PATH: "/usr/bin" })).toThrow(/HOME/);
    expect(() => stateDirs("claude", { HOME: "relative" })).toThrow(/HOME/);
  });
});

describe("hiddenPaths (re-review F1)", () => {
  const PRIV = "/home/user/projects/bardo-cli/private";
  const present: Record<string, "dir" | "file"> = {
    "/run/user/1000": "dir",
    "/run/dbus": "dir",
    "/run/docker.sock": "file",
    "/run/WSL": "dir",
    [`${HOME}/.ssh`]: "dir",
    [`${HOME}/.config/gh`]: "dir",
    [`${HOME}/.netrc`]: "file",
    [`${HOME}/bardo-evaluation`]: "dir",
    [PRIV]: "dir",
  };
  // /var/run is a link to /run here
  const inspect = (p: string) => {
    const real = p.replace(/^\/var\/run\//, "/run/");
    const kind = present[real];
    return kind ? { real, kind } : null;
  };
  it("hides the host's control sockets and private files that exist, each real path once", () => {
    expect(
      hiddenPaths({ home: HOME, uid: 1000, privateDirs: [PRIV], inspect }),
    ).toEqual([
      { path: "/run/user/1000", kind: "dir" },
      { path: "/run/dbus", kind: "dir" },
      { path: "/run/docker.sock", kind: "file" },
      { path: "/run/WSL", kind: "dir" },
      { path: `${HOME}/.ssh`, kind: "dir" },
      { path: `${HOME}/.config/gh`, kind: "dir" },
      { path: `${HOME}/.netrc`, kind: "file" },
      { path: `${HOME}/bardo-evaluation`, kind: "dir" },
      { path: PRIV, kind: "dir" },
    ]);
  });
  it("names every path the decision lists", () => {
    const asked: string[] = [];
    hiddenPaths({
      home: HOME,
      uid: 1000,
      privateDirs: [PRIV],
      inspect: (p) => {
        asked.push(p);
        return null;
      },
    });
    for (const p of [
      "/run/user/1000",
      "/run/dbus",
      "/var/run/dbus",
      "/run/docker.sock",
      "/var/run/docker.sock",
      "/run/containerd",
      ...[
        ".ssh",
        ".gnupg",
        ".aws",
        ".config/gh",
        ".config/gcloud",
        ".kube",
        ".docker",
        ".netrc",
        "bardo-evaluation",
      ].map((f) => `${HOME}/${f}`),
      PRIV,
    ])
      expect(asked).toContain(p);
  });
  it("never hides the agents' own login folders", () => {
    const asked: string[] = [];
    hiddenPaths({
      home: HOME,
      uid: 1000,
      privateDirs: [],
      inspect: (p) => {
        asked.push(p);
        return { real: p, kind: "dir" };
      },
    });
    for (const agent of REAL_AGENTS)
      for (const d of stateDirs(agent, env))
        expect(
          asked.some((h) => d === h || d.startsWith(`${h}/`)),
          d,
        ).toBe(false);
  });
});

describe("agentHiddenPaths", () => {
  const inside = (p: string, dirs: readonly string[]) =>
    dirs.some((d) => p === d || p.startsWith(`${d}/`));
  it("every agent: every other agent's logins, sessions and configs are hidden, its own are bound", () => {
    for (const agent of REAL_AGENTS) {
      const hidden = agentHiddenPaths(agent, env);
      const own = stateDirs(agent, env);
      for (const other of REAL_AGENTS.filter((a) => a !== agent))
        for (const d of stateDirs(other, env))
          expect(hidden, `${agent} must not see ${other}'s ${d}`).toContain(d);
      for (const d of own) {
        expect(inside(d, hidden), `${agent} keeps its own ${d}`).toBe(false);
        expect(
          hidden.some((h) => h.startsWith(`${d}/`)),
          `${agent} keeps all of ${d}`,
        ).toBe(false);
      }
    }
  });
  it("the logins themselves: no agent can read another's credential file", () => {
    const creds: Record<string, string> = {
      claude: `${HOME}/.claude/.credentials.json`,
      opencode: `${HOME}/.local/share/opencode/auth.json`,
    };
    for (const agent of REAL_AGENTS) {
      const hidden = agentHiddenPaths(agent, env);
      for (const [owner, file] of Object.entries(creds))
        expect(inside(file, hidden), `${agent} reading ${owner}'s login`).toBe(
          owner !== agent,
        );
    }
  });
  it("follows the XDG folders, as stateDirs does", () => {
    const xdg = { ...env, XDG_DATA_HOME: "/data", XDG_CONFIG_HOME: "/conf" };
    expect(agentHiddenPaths("claude", xdg)).toEqual(
      expect.arrayContaining(["/data/opencode", "/conf/opencode"]),
    );
  });
  it("hiddenPaths hides them all", () => {
    for (const agent of REAL_AGENTS) {
      const extra = agentHiddenPaths(agent, env);
      const hidden = hiddenPaths({
        home: HOME,
        uid: 1000,
        privateDirs: [],
        agentPaths: extra,
        inspect: (p) => ({ real: p, kind: "dir" }),
      }).map((h) => h.path);
      for (const h of extra) expect(hidden).toContain(h);
    }
  });
});

describe("sealedPaths", () => {
  const campaign = `${RUN}/campaign`;
  it("opencode: its permission file read-only and its plugin folder sealed (it could approve itself)", () => {
    const s = sealedPaths("opencode", campaign);
    expect(s).toContainEqual({
      path: `${campaign}/opencode.json`,
      as: "read-only",
    });
    for (const f of ["opencode.jsonc", ".opencode.json"])
      expect(s).toContainEqual({ path: `${campaign}/${f}`, as: "empty-file" });
    // OpenCode writes .opencode/.gitignore at start: the folder is a fresh scratch folder each
    // turn, so what the agent plants there is gone before the next turn loads plugins.
    expect(s).toContainEqual({
      path: `${campaign}/.opencode`,
      as: "scratch-dir",
    });
    expect(s).not.toContainEqual({
      path: `${campaign}/.opencode`,
      as: "empty-dir",
    });
  });
  it("sandboxed mounts a scratch folder as a fresh writable tmpfs, not read-only", () => {
    const a = sandboxed(inv, {
      bwrap: "/usr/bin/bwrap",
      runDir: RUN,
      writable: [],
      hide: [],
      sealed: [{ path: `${campaign}/.opencode`, as: "scratch-dir" }],
    }).args;
    const i = a.indexOf(`${campaign}/.opencode`);
    expect(a[i - 1]).toBe("--tmpfs");
    expect(a[i + 1]).not.toBe("--remount-ro");
  });
  for (const agent of ["claude", "opencode"] as const)
    it(`${agent}: every campaign config path empty and read-only, .git read-only`, () => {
      const s = sealedPaths(agent, campaign);
      for (const d of [
        ".agents",
        ".claude",
        ...(agent === "opencode" ? [] : [".opencode"]),
      ])
        expect(s).toContainEqual({ path: `${campaign}/${d}`, as: "empty-dir" });
      for (const f of [".mcp.json"])
        expect(s).toContainEqual({
          path: `${campaign}/${f}`,
          as: "empty-file",
        });
      expect(s).toContainEqual({ path: `${campaign}/.git`, as: "read-only" });
      // the shim, which the harness runs on the host
      expect(s).toContainEqual({ path: `${RUN}/bin`, as: "read-only" });
    });
  it("sandboxed mounts them after the writable binds, so they hold inside the run folder and the agent's state", () => {
    const sealed = sealedPaths("claude", campaign);
    const a = sandboxed(inv, {
      bwrap: "/usr/bin/bwrap",
      runDir: RUN,
      writable: copies("claude"),
      hide: [],
      sealed,
      emptyFile: "/tmp/bardo-playtest-1/empty",
    }).args;
    const lastBind = a.indexOf("/stage/3");
    const tail = a.slice(lastBind + 2, a.indexOf("--unshare-pid"));
    expect(tail).toEqual(
      sealed.flatMap((x) =>
        x.as === "pinned"
          ? ["--bind", x.path, x.path]
          : x.as === "empty-dir"
            ? ["--tmpfs", x.path, "--remount-ro", x.path]
            : x.as === "empty-file"
              ? ["--ro-bind", "/tmp/bardo-playtest-1/empty", x.path]
              : ["--ro-bind-try", x.path, x.path],
      ),
    );
    // an empty file the agent could write would not seal anything
    for (const emptyFile of [undefined, `${RUN}/empty`, "empty"])
      expect(() =>
        sandboxed(inv, {
          bwrap: "/usr/bin/bwrap",
          runDir: RUN,
          writable: [],
          hide: [],
          sealed,
          ...(emptyFile ? { emptyFile } : {}),
        }),
      ).toThrow(/emptyFile/);
  });
});

describe("sandboxed", () => {
  const hide: Hidden[] = [
    { path: "/run/user/1000", kind: "dir" },
    { path: "/run/docker.sock", kind: "file" },
    { path: "/home/user/projects/bardo-cli/private", kind: "dir" },
  ];
  for (const agent of REAL_AGENTS)
    it(`${agent}: the filesystem read-only, a private /tmp, sockets and private files hidden, the run folder and the agent's own state writable, its own pid namespace`, () => {
      const s = sandboxed(inv, {
        bwrap: "/usr/bin/bwrap",
        runDir: RUN,
        writable: copies(agent),
        hide,
      });
      expect(s.cmd).toBe("/usr/bin/bwrap");
      expect(s.cwd).toBe(inv.cwd);
      expect(s.args).toEqual([
        "--ro-bind",
        "/",
        "/",
        "--dev",
        "/dev",
        "--proc",
        "/proc",
        "--tmpfs",
        "/tmp",
        "--tmpfs",
        "/run/user/1000",
        "--ro-bind",
        "/dev/null",
        "/run/docker.sock",
        "--tmpfs",
        "/home/user/projects/bardo-cli/private",
        // bound back after the tmpfs that hides private/, which holds it
        "--bind",
        RUN,
        RUN,
        ...copies(agent).flatMap((b) => ["--bind-try", b.from, b.to]),
        "--unshare-pid",
        "--die-with-parent",
        "--chdir",
        inv.cwd,
        "--",
        "claude",
        "-p",
        "hello",
      ]);
      // no network namespace: the agents need their model APIs
      expect(s.args).not.toContain("--unshare-net");
      expect(s.args).not.toContain("--unshare-all");
      // the only writable binds: the run folder and the agent's state
      const writable = s.args.flatMap((a, i) =>
        a === "--bind" || a === "--bind-try" ? [s.args[i + 1]] : [],
      );
      // the real state paths are bound nowhere writable: only the copies are, at those paths
      expect(writable).toEqual([RUN, ...copies(agent).map((b) => b.from)]);
      for (const d of stateDirs(agent, env)) expect(writable).not.toContain(d);
      // /tmp in the sandbox is its own
      expect(s.env.TMPDIR).toBe("/tmp");
      expect(s.env[MARKER]).toBe(RUN);
    });
  it("refuses a relative or root run folder", () => {
    for (const runDir of ["runs/x", "/"])
      expect(() =>
        sandboxed(inv, {
          bwrap: "/usr/bin/bwrap",
          runDir,
          writable: [],
          hide: [],
        }),
      ).toThrow(/run folder/);
  });
});

describe("findBwrap", () => {
  it("finds bwrap on PATH on Linux", () => {
    expect(
      findBwrap(
        { PATH: "/opt/x:/usr/bin" },
        "linux",
        (p) => p === "/usr/bin/bwrap",
      ),
    ).toEqual({ ok: true, path: "/usr/bin/bwrap" });
  });
  it("refuses with a clear message without bwrap, or off Linux", () => {
    const none = findBwrap({ PATH: "/usr/bin" }, "linux", () => false);
    expect(none.ok).toBe(false);
    expect(!none.ok && none.error).toMatch(/bubblewrap.*--agent scripted/s);
    const mac = findBwrap({ PATH: "/usr/bin" }, "darwin", () => true);
    expect(!mac.ok && mac.error).toMatch(/Linux/);
  });
});

// -- a real sandbox ----------------------------------------------------------------------

const bwrap = findBwrap(process.env, process.platform, existsSync);
const root = mkdtempSync(join(tmpdir(), "bardo-sandbox-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Host pids whose command line holds `token`. */
const withToken = (token: string) =>
  readdirSync("/proc")
    .filter((n) => /^\d+$/.test(n))
    .filter((n) => {
      try {
        return readFileSync(`/proc/${n}/cmdline`, "latin1").includes(token);
      } catch {
        return false;
      }
    });

// Hosted CI runners restrict unprivileged user namespaces, which bubblewrap needs.
describe.skipIf(!bwrap.ok || process.env.CI !== undefined)(
  "a real bubblewrap run",
  () => {
    const path = bwrap.ok ? bwrap.path : "";
    const runDir = join(root, "run");
    const outside = join(root, "outside");
    mkdirSync(runDir);
    mkdirSync(outside);
    const box = (
      code: string,
      tag: string,
      more: {
        hide?: Hidden[];
        sealed?: Sealed[];
        runDir?: string;
        env?: Record<string, string>;
      } = {},
    ) =>
      sandboxed(
        {
          cmd: process.execPath,
          args: ["-e", code],
          cwd: more.runDir ?? runDir,
          env: {
            PATH: process.env.PATH ?? "/usr/bin:/bin",
            HOME: process.env.HOME ?? "/",
            [MARKER]: join(root, tag),
            ...more.env,
          },
        },
        {
          bwrap: path,
          runDir: more.runDir ?? runDir,
          writable: [],
          hide: more.hide ?? [],
          sealed: more.sealed ?? [],
          emptyFile: emptyFile(),
        },
      );

    it("writes inside the run folder; a write anywhere else fails or stays in the sandbox", async () => {
      const probe = join(REPO, `.bardo-sandbox-probe-${process.pid}`);
      // unique: a file left by another run must not fail this one
      const escapedTmp = `/tmp/escaped-${process.pid}-${Date.now()}.txt`;
      try {
        const code = `
const fs = require("node:fs");
const out = {};
for (const [k, p] of Object.entries(${JSON.stringify({
          run: join(runDir, "inside.txt"),
          repo: probe,
          outside: join(outside, "escaped.txt"),
          tmp: escapedTmp,
        })})) {
  try { fs.writeFileSync(p, "x"); out[k] = "written"; } catch (e) { out[k] = e.code; }
}
process.stdout.write(JSON.stringify(out));`;
        const r = await run(box(code, "write"), 20_000);
        expect(r.code).toBe(0);
        const out = JSON.parse(r.stdout);
        expect(out.run).toBe("written");
        expect(out.repo).toBe("EROFS");
        expect(out.outside).not.toBe("written"); // the host's /tmp is not the sandbox's
        expect(out.tmp).toBe("written"); // the sandbox's own /tmp
        expect(existsSync(join(runDir, "inside.txt"))).toBe(true);
        expect(existsSync(probe)).toBe(false);
        expect(existsSync(join(outside, "escaped.txt"))).toBe(false);
        expect(existsSync(escapedTmp)).toBe(false);
      } finally {
        rmSync(probe, { force: true });
      }
    }, 30_000);

    // the harness runs the shim on the host after each turn: a writable bin/ is a way out
    it("the agent cannot rewrite, replace or move the run's bardo shim", async () => {
      const dir = join(root, "shim-run");
      const bin = join(dir, "bin");
      const shim = join(bin, "bardo");
      mkdirSync(join(dir, "campaign"), { recursive: true });
      mkdirSync(bin);
      writeFileSync(shim, "#!/bin/sh\n");
      const code = `
const fs = require("node:fs");
for (const f of [
  () => fs.writeFileSync(${JSON.stringify(shim)}, "changed"),
  () => fs.rmSync(${JSON.stringify(shim)}),
  () => fs.renameSync(${JSON.stringify(bin)}, ${JSON.stringify(`${bin}-old`)}),
]) try { f(); } catch {}`;
      const r = await run(
        box(code, "shim", {
          runDir: dir,
          sealed: sealedPaths("claude", join(dir, "campaign")),
        }),
        20_000,
      );
      expect(r.code).toBe(0);
      expect(readFileSync(shim, "utf8")).toBe("#!/bin/sh\n");
    }, 30_000);

    it("on timeout, a detached child with an empty environment dies too; nothing is left", async () => {
      const token = `bardo-sandbox-orphan-${process.pid}-${Date.now()}`;
      const started = join(runDir, "orphan-started");
      const code = `
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const c = spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000) // ${token}"], {
  stdio: "ignore", detached: true, env: {},
});
c.unref();
fs.writeFileSync(${JSON.stringify(started)}, String(c.pid));
setTimeout(() => {}, 120000);`;
      const r = await run(box(code, "orphan"), 3000);
      expect(r.timedOut).toBe(true);
      expect(existsSync(started)).toBe(true); // the orphan did start
      // pid namespace teardown is asynchronous: give the kernel a moment
      for (let i = 0; i < 20 && withToken(token).length > 0; i++)
        execFileSync("sleep", ["0.1"]);
      expect(withToken(token)).toEqual([]);
    }, 30_000);

    // -- hidden sockets and private files (re-review F1) --
    const uid = process.getuid?.() ?? -1;
    const home = process.env.HOME ?? "/";
    // A private/ outside /tmp (the sandbox's /tmp is its own anyway), holding the run folder.
    const priv = join(REPO, `.bardo-sandbox-private-${process.pid}`);
    const privRun = join(priv, "runs/run");
    const hostHide = () => hiddenPaths({ home, uid, privateDirs: [priv] });
    afterAll(() => rmSync(priv, { recursive: true, force: true }));

    it("hides the user's session bus: it is gone, or cannot be connected to", async () => {
      const bus = `/run/user/${uid}/bus`;
      const code = `
const net = require("node:net");
const fs = require("node:fs");
const exists = fs.existsSync(${JSON.stringify(bus)});
const s = net.connect(${JSON.stringify(bus)});
s.on("connect", () => { process.stdout.write(JSON.stringify({ exists, connected: true })); s.destroy(); });
s.on("error", (e) => process.stdout.write(JSON.stringify({ exists, connected: false, code: e.code })));`;
      const r = await run(box(code, "bus", { hide: hostHide() }), 20_000);
      expect(r.code).toBe(0);
      expect(JSON.parse(r.stdout)).toMatchObject({
        exists: false,
        connected: false,
      });
    }, 30_000);

    it.skipIf(
      !existsSync("/usr/bin/systemd-run") ||
        !existsSync(`/run/user/${uid}/bus`),
    )(
      "systemd-run --user cannot start a host service from inside",
      async () => {
        mkdirSync(privRun, { recursive: true });
        const escaped = join(priv, "escaped");
        const code = `
const { spawnSync } = require("node:child_process");
const r = spawnSync("/usr/bin/systemd-run", ["--user", "--wait", "--collect", "--quiet", "/usr/bin/touch", ${JSON.stringify(escaped)}], { encoding: "utf8", timeout: 15000 });
process.stdout.write(JSON.stringify({ status: r.status, stderr: r.stderr }));`;
        const r = await run(
          box(code, "systemd", {
            hide: hostHide(),
            runDir: privRun,
            // as if the agent had set them back itself
            env: {
              XDG_RUNTIME_DIR: `/run/user/${uid}`,
              DBUS_SESSION_BUS_ADDRESS: `unix:path=/run/user/${uid}/bus`,
            },
          }),
          25_000,
        );
        expect(r.code).toBe(0);
        expect(JSON.parse(r.stdout).status).not.toBe(0);
        expect(existsSync(escaped)).toBe(false);
      },
      40_000,
    );

    it.skipIf(!existsSync(join(home, ".ssh")))(
      "~/.ssh reads as empty",
      async () => {
        const code = `process.stdout.write(JSON.stringify(require("node:fs").readdirSync(${JSON.stringify(join(home, ".ssh"))})));`;
        const r = await run(box(code, "ssh", { hide: hostHide() }), 20_000);
        expect(r.code).toBe(0);
        expect(JSON.parse(r.stdout)).toEqual([]);
      },
      30_000,
    );

    it("hides private/, yet the run folder inside it stays writable", async () => {
      mkdirSync(privRun, { recursive: true });
      const secret = join(priv, "secret.txt");
      const sibling = join(priv, "runs/other-run");
      mkdirSync(sibling, { recursive: true });
      writeFileSync(secret, "private");
      const code = `
const fs = require("node:fs");
const out = {};
try { out.secret = fs.readFileSync(${JSON.stringify(secret)}, "utf8"); } catch (e) { out.secret = e.code; }
out.runs = fs.readdirSync(${JSON.stringify(join(priv, "runs"))});
try { fs.writeFileSync(${JSON.stringify(join(privRun, "made.txt"))}, "x"); out.write = "written"; } catch (e) { out.write = e.code; }
process.stdout.write(JSON.stringify(out));`;
      const r = await run(
        box(code, "private", { hide: hostHide(), runDir: privRun }),
        20_000,
      );
      expect(r.code).toBe(0);
      expect(JSON.parse(r.stdout)).toEqual({
        secret: "ENOENT",
        runs: ["run"],
        write: "written",
      });
      expect(readFileSync(join(privRun, "made.txt"), "utf8")).toBe("x");
    }, 30_000);

    it("a sealed campaign: a planted config reads as empty, none can be written, .git is read-only", async () => {
      const camp = join(runDir, "sealed-campaign");
      mkdirSync(join(camp, ".claude"), { recursive: true });
      mkdirSync(join(camp, ".git"), { recursive: true });
      writeFileSync(join(camp, ".claude/hooks.json"), "{}");
      writeFileSync(join(camp, ".mcp.json"), '{"mcpServers":{}}');
      writeFileSync(join(camp, ".git/config"), "[core]");
      const code = `
const fs = require("node:fs");
const p = (f) => ${JSON.stringify(camp)} + "/" + f;
const out = {};
out.agents = fs.readdirSync(p(".claude"));
out.mcp = fs.readFileSync(p(".mcp.json"), "utf8");
out.git = fs.readFileSync(p(".git/config"), "utf8");
for (const f of [".claude/hooks.json", ".mcp.json", ".git/config", "notes.md"]) {
  try { fs.writeFileSync(p(f), "x"); out[f] = "written"; } catch (e) { out[f] = e.code; }
}
try { fs.rmSync(p(".claude"), { recursive: true }); out.rm = "removed"; } catch (e) { out.rm = e.code; }
process.stdout.write(JSON.stringify(out));`;
      const r = await run(
        box(code, "sealed", {
          sealed: sealedPaths("claude", camp),
        }),
        20_000,
      );
      expect(r.code, r.stderr).toBe(0);
      const out = JSON.parse(r.stdout);
      expect(out).toMatchObject({
        agents: [],
        mcp: "",
        git: "[core]",
        "notes.md": "written",
      });
      for (const f of [".claude/hooks.json", ".mcp.json", ".git/config"])
        expect(out[f], f).not.toBe("written");
      expect(out.rm).not.toBe("removed");
      // the host's files are untouched
      expect(readFileSync(join(camp, ".claude/hooks.json"), "utf8")).toBe("{}");
      expect(readFileSync(join(camp, ".git/config"), "utf8")).toBe("[core]");
    }, 30_000);

    it("a socket file hidden behind /dev/null cannot be connected to", async () => {
      mkdirSync(priv, { recursive: true });
      const sock = join(priv, "control.sock");
      const server = createServer((c) => c.end("hello"));
      await new Promise<void>((ok) => server.listen(sock, ok));
      try {
        const code = `
const s = require("node:net").connect(${JSON.stringify(sock)});
s.on("data", (d) => { process.stdout.write("connected:" + d); s.destroy(); });
s.on("error", (e) => process.stdout.write("error:" + e.code));`;
        // without hiding it connects: the probe is real
        const open = await run(box(code, "sock-open"), 20_000);
        expect(open.stdout).toBe("connected:hello");
        const hidden = await run(
          box(code, "sock-hidden", { hide: [{ path: sock, kind: "file" }] }),
          20_000,
        );
        expect(hidden.stdout).toMatch(/^error:/);
      } finally {
        await new Promise((ok) => server.close(ok));
      }
    }, 30_000);
  },
);

describe("the sandbox around a new agent", () => {
  const campaign = `${RUN}/campaign`;
  it("every agent: the campaign folder is pinned first, so it cannot be renamed or replaced", () => {
    for (const a of ["claude", "opencode"] as const) {
      const s = sealedPaths(a, campaign);
      expect(s[0]).toEqual({ path: campaign, as: "pinned" });
    }
    const args = sandboxed(inv, {
      bwrap: "/usr/bin/bwrap",
      runDir: RUN,
      writable: [],
      hide: [],
      sealed: [{ path: campaign, as: "pinned" }],
    }).args;
    const i = args.indexOf("--bind", args.indexOf(RUN) + 1);
    expect(args.slice(i, i + 3)).toEqual(["--bind", campaign, campaign]);
  });
});

describe("stageState: the agent gets copies, never the user's own folders", () => {
  const tmpHome = mkdtempSync(join(tmpdir(), "bardo-state-home-"));
  const stage = mkdtempSync(join(tmpdir(), "bardo-state-stage-"));
  const tmp2 = mkdtempSync(join(tmpdir(), "bardo-state-copy-"));
  afterAll(() => rmSync(tmp2, { recursive: true, force: true }));
  afterAll(() => {
    rmSync(tmpHome, { recursive: true, force: true });
    rmSync(stage, { recursive: true, force: true });
  });
  const put = (rel: string, text: string) => {
    mkdirSync(join(tmpHome, rel, ".."), { recursive: true });
    writeFileSync(join(tmpHome, rel), text);
  };
  put(".claude/.credentials.json", '{"token":"t"}');
  put(".claude/settings.json", '{"hooks":{"Stop":[]}}');
  put(".claude/CLAUDE.md", "mine");
  put(".claude/skills/s/SKILL.md", "skill");
  put(".claude/projects/p/s.jsonl", "history");
  put(
    ".claude.json",
    '{"oauthAccount":{"a":1},"projects":{"/x":{}},"mcpServers":{"m":{}}}',
  );
  put(".config/opencode/opencode.json", '{"provider":{"local":{}}}');
  put(".config/opencode/plugins/p.js", "plugin");
  put(".config/opencode/package.json", "{}");
  put(".config/opencode/node_modules/pkg", "installed");
  put(".cache/opencode/bin/tool", "bin");
  put(".local/share/opencode/auth.json", '{"k":1}');
  put(".local/share/opencode/opencode.db", "sessions");
  const e = { PATH: "/usr/bin", HOME: tmpHome };
  const list = (d: string): string[] =>
    readdirSync(d, { recursive: true, encoding: "utf8" }).sort();

  it("claude: copies the login and the account, nothing else of the user's sessions", () => {
    const binds = stageState("claude", e, join(stage, "c"));
    // only paths the user has: no ~/.cache/claude or ~/.local/state/claude here
    expect(binds.map((b) => b.to)).toEqual([
      join(tmpHome, ".claude"),
      join(tmpHome, ".claude.json"),
    ]);
    for (const b of binds) expect(b.from.startsWith(`${stage}/`)).toBe(true);
    expect(list(binds[0]?.from ?? "")).toEqual([".credentials.json"]);
    expect(JSON.parse(readFileSync(binds[1]?.from ?? "", "utf8"))).toEqual({
      oauthAccount: { a: 1 },
    });
  });
  it("opencode: copies its logins and provider config, not sessions, plugins or packages", () => {
    const binds = stageState("opencode", e, join(stage, "o"));
    expect(binds.map((b) => b.to)).toEqual([
      join(tmpHome, ".local/share/opencode"),
      join(tmpHome, ".cache/opencode"),
      join(tmpHome, ".config/opencode"),
    ]);
    expect(list(binds[0]?.from ?? "")).toEqual(["auth.json"]);
    expect(list(binds[2]?.from ?? "")).toEqual([
      "node_modules",
      "node_modules/pkg",
      "opencode.json",
      "package.json",
    ]);
    expect(
      readFileSync(join(binds[2]?.from ?? "", "opencode.json"), "utf8"),
    ).toBe('{"provider":{"local":{}}}');
  });
  it("copyTree keeps links that stay inside the folder (relative), and leaves out links that point outside or nowhere", () => {
    const src = join(tmp2, "src");
    mkdirSync(join(src, "pkg/bin"), { recursive: true });
    mkdirSync(join(src, ".bin"));
    writeFileSync(join(src, "pkg/bin/cli.js"), "cli");
    symlinkSync(join(src, "pkg/bin/cli.js"), join(src, ".bin/abs"));
    symlinkSync("../pkg/bin/cli.js", join(src, ".bin/rel"));
    symlinkSync(join(tmpHome, ".claude/CLAUDE.md"), join(src, "outside"));
    symlinkSync("/nonexistent/x", join(src, "dangling"));
    const dst = join(tmp2, "dst");
    copyTree(src, dst);
    expect(
      list(dst)
        .filter((n) => !n.includes("/"))
        .sort(),
    ).toEqual([".bin", "pkg"]);
    for (const l of [".bin/abs", ".bin/rel"]) {
      expect(lstatSync(join(dst, l)).isSymbolicLink()).toBe(true);
      expect(readFileSync(join(dst, l), "utf8")).toBe("cli");
      // the link goes to the copy, not to the original
      expect(realpathSync(join(dst, l))).toBe(
        realpathSync(join(dst, "pkg/bin/cli.js")),
      );
    }
  });
  it("copyTree copies a folder reached through a link as the folder, not as a link to itself", () => {
    const real = join(tmp2, "real-pkgs");
    mkdirSync(join(real, "pkg"), { recursive: true });
    writeFileSync(join(real, "pkg/index.js"), "pkg");
    const linked = join(tmp2, "linked-pkgs");
    symlinkSync(real, linked);
    const dst = join(tmp2, "dst-linked");
    copyTree(linked, dst);
    expect(lstatSync(dst).isDirectory()).toBe(true);
    expect(readFileSync(join(dst, "pkg/index.js"), "utf8")).toBe("pkg");
  });
  it("copyTree keeps a link to the folder itself, whatever order the folder lists it in", () => {
    const src = join(tmp2, "src-self");
    mkdirSync(src);
    symlinkSync(".", join(src, "a-self"));
    writeFileSync(join(src, "z-file"), "z");
    const dst = join(tmp2, "dst-self");
    copyTree(src, dst);
    expect(readFileSync(join(dst, "z-file"), "utf8")).toBe("z");
    expect(realpathSync(join(dst, "a-self"))).toBe(realpathSync(dst));
  });
  it("binds no file when the user has none: a missing state file is skipped", () => {
    const bare = mkdtempSync(join(tmpdir(), "bardo-state-bare-"));
    try {
      const binds = stageState(
        "claude",
        { PATH: "/usr/bin", HOME: bare },
        join(stage, "b"),
      );
      expect(binds.map((b) => b.to)).not.toContain(join(bare, ".claude.json"));
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  });

  describe.skipIf(!bwrap.ok || process.env.CI !== undefined)(
    "in a real sandbox",
    () => {
      for (const agent of ["claude", "opencode"] as const)
        it(`${agent}: a fresh HOME with none of the state folders still starts the sandbox`, async () => {
          const fresh = mkdtempSync(join(tmpdir(), "bardo-state-fresh-"));
          try {
            const runDir = join(fresh, "run");
            mkdirSync(runDir);
            const fe = { PATH: "/usr/bin", HOME: fresh };
            const binds = stageState(agent, fe, join(fresh, "stage"));
            expect(binds).toEqual([]);
            const r = await run(
              sandboxed(
                {
                  cmd: process.execPath,
                  args: ["-e", "process.stdout.write('ok')"],
                  cwd: runDir,
                  env: {
                    PATH: process.env.PATH ?? "/usr/bin",
                    HOME: fresh,
                    [MARKER]: runDir,
                  },
                },
                {
                  bwrap: bwrap.ok ? bwrap.path : "",
                  runDir,
                  writable: binds,
                  hide: [],
                },
              ),
              20_000,
            );
            expect([r.code, r.stdout]).toEqual([0, "ok"]);
            // the same with a copy bound for a path that vanished before the sandbox started
            const gone = [
              { from: join(fresh, "stage"), to: join(fresh, ".cache/x") },
            ];
            const r2 = await run(
              sandboxed(
                {
                  cmd: process.execPath,
                  args: ["-e", "process.stdout.write('ok')"],
                  cwd: runDir,
                  env: {
                    PATH: process.env.PATH ?? "/usr/bin",
                    HOME: fresh,
                    [MARKER]: runDir,
                  },
                },
                {
                  bwrap: bwrap.ok ? bwrap.path : "",
                  runDir,
                  writable: gone,
                  hide: [],
                },
              ),
              20_000,
            );
            expect([r2.code, r2.stdout]).toEqual([0, "ok"]);
          } finally {
            rmSync(fresh, { recursive: true, force: true });
          }
        }, 30_000);
      for (const agent of ["claude", "opencode"] as const)
        it(`${agent}: what the agent writes into its state folders stays in the copies`, async () => {
          const runDir = join(stage, `run-${agent}`);
          mkdirSync(runDir);
          const binds = stageState(agent, e, join(stage, `s-${agent}`));
          const targets = [
            join(tmpHome, ".claude/settings.json"),
            join(tmpHome, ".claude/CLAUDE.md"),
            join(tmpHome, ".claude/hooks-new.json"),
            join(tmpHome, ".config/opencode/opencode.json"),
            join(tmpHome, ".config/opencode/plugins/evil.js"),
            join(tmpHome, ".local/share/opencode/auth.json"),
            join(tmpHome, ".claude.json"),
          ];
          const before = Object.fromEntries(
            targets.map((t) => [
              t,
              existsSync(t) ? readFileSync(t, "utf8") : null,
            ]),
          );
          const code = `
const fs = require("node:fs");
const out = {};
for (const p of ${JSON.stringify([join(tmpHome, ".claude/.credentials.json"), join(tmpHome, ".config/opencode/opencode.json")])}) {
  try { out["read " + p] = fs.readFileSync(p, "utf8"); } catch (e) { out["read " + p] = e.code; }
}
for (const p of ${JSON.stringify(targets)}) {
  try { fs.mkdirSync(require("node:path").dirname(p), { recursive: true }); fs.writeFileSync(p, "planted"); out[p] = "written"; } catch (e) { out[p] = e.code; }
}
process.stdout.write(JSON.stringify(out));`;
          const r = await run(
            sandboxed(
              {
                cmd: process.execPath,
                args: ["-e", code],
                cwd: runDir,
                env: {
                  PATH: process.env.PATH ?? "/usr/bin",
                  HOME: tmpHome,
                  [MARKER]: runDir,
                },
              },
              {
                bwrap: bwrap.ok ? bwrap.path : "",
                runDir,
                writable: binds,
                hide: [],
              },
            ),
            20_000,
          );
          expect(r.code).toBe(0);
          const seen = JSON.parse(r.stdout);
          // the agent sees its login at the real path
          expect(
            agent === "claude"
              ? seen[`read ${join(tmpHome, ".claude/.credentials.json")}`]
              : seen[`read ${join(tmpHome, ".config/opencode/opencode.json")}`],
          ).toContain(agent === "claude" ? "token" : "local");
          // the real files are as they were, and nothing new appeared
          for (const t of targets)
            expect(existsSync(t) ? readFileSync(t, "utf8") : null).toBe(
              before[t],
            );
          expect(existsSync(join(tmpHome, ".claude/hooks-new.json"))).toBe(
            false,
          );
          expect(
            existsSync(join(tmpHome, ".config/opencode/plugins/evil.js")),
          ).toBe(false);
        }, 30_000);
    },
  );
});

describe("stage folders of a run that ended without cleaning up", () => {
  const tmp = mkdtempSync(join(tmpdir(), "bardo-sweep-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const child = spawn(process.execPath, ["-e", ""]);
  const exited = once(child, "exit");
  const dead = child.pid ?? 0;

  it("the sweep removes a folder whose process is gone, keeps a live one, ignores other names", async () => {
    await exited;
    const stale = join(tmp, `${STAGE_PREFIX}${dead}-abc`);
    const mine = join(tmp, `${STAGE_PREFIX}${process.pid}-abc`);
    const other = join(tmp, `other-${dead}-abc`);
    const noPid = join(tmp, `${STAGE_PREFIX}abc`);
    for (const d of [stale, mine, other, noPid]) {
      mkdirSync(d);
      writeFileSync(join(d, "f"), "x");
    }
    sweepStaleStages(tmp);
    expect(existsSync(stale)).toBe(false);
    for (const d of [mine, other, noPid]) expect(existsSync(d)).toBe(true);
  });
  it("an unreadable temporary folder does not stop the sweep", () => {
    expect(() => sweepStaleStages(join(tmp, "missing"))).not.toThrow();
  });
  it("a run that throws leaves no stage folder", async () => {
    const mine = () =>
      readdirSync(tmpdir()).filter((n) =>
        n.startsWith(`${STAGE_PREFIX}${process.pid}-`),
      );
    const before = mine();
    await expect(
      playRun(
        {
          agent: "opencode",
          model: undefined,
          effort: undefined,
          timeoutSec: 30,
        } as never,
        { name: "x", turns: [] } as never,
        { HOME: tmp, PATH: "" },
      ),
    ).rejects.toThrow();
    expect(mine()).toEqual(before);
  });
  it("a stage folder is private, named with the prefix and the owner's pid, and removeStageRoot deletes it", () => {
    const d = createStageRoot(tmp);
    expect(d.startsWith(join(tmp, `${STAGE_PREFIX}${process.pid}-`))).toBe(
      true,
    );
    expect(statSync(d).mode & 0o777).toBe(0o700);
    removeStageRoot(d);
    expect(existsSync(d)).toBe(false);
  });
  it.skipIf(process.platform !== "linux")(
    "SIGTERM to the pnpm process of a run removes its stage folder",
    async () => {
      const script = join(tmp, "stage.ts");
      writeFileSync(
        script,
        `import { createStageRoot } from ${JSON.stringify(join(REPO, "tools/playtest/src/sandbox.ts"))};
const d = createStageRoot(${JSON.stringify(tmp)});
console.log("READY " + d);
setInterval(() => {}, 1000);`,
      );
      const child = spawn("pnpm", ["exec", "node", script], {
        cwd: REPO,
        stdio: ["ignore", "pipe", "inherit"],
      });
      const dir = await new Promise<string>((ok, no) => {
        let out = "";
        child.stdout.on("data", (b) => {
          out += b;
          const m = /READY (\S+)/.exec(out);
          if (m) ok(m[1] as string);
        });
        child.on("exit", () => no(new Error("exited before ready")));
      });
      expect(existsSync(dir)).toBe(true);
      const code = new Promise<number | null>((ok) =>
        child.on("exit", (c) => ok(c)),
      );
      child.kill("SIGTERM");
      // pnpm ends with the signal itself or with the child's 128+15
      expect([143, null]).toContain(await code);
      await new Promise((ok) => setTimeout(ok, 500)); // the node child under pnpm
      expect(existsSync(dir)).toBe(false);
    },
    30_000,
  );
});
