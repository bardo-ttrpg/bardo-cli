// The sandbox every real agent runs in: bubblewrap, Linux only. The
// whole filesystem is read-only; the run folder and throwaway copies of the agent's own login
// and config folders (stageState) are the only writable binds, so nothing the agent writes
// there reaches the user's real folders; /tmp is a private tmpfs; the agent gets its own pid namespace,
// so killing bwrap ends every process it started, detached or not. The host's control sockets
// (the user's systemd and D-Bus, docker, containerd, WSL interop) and private folders (keys,
// cloud logins, private/) are hidden behind empty tmpfs mounts (re-review F1): a read-only
// socket still connects, and through it a host service would run outside the sandbox. The
// network stays on: the agents need their model APIs. The scripted player runs no agent and
// needs no sandbox.
import {
  chmodSync,
  copyFileSync,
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
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import type { Invocation } from "@bardo/agents";
import { type Agent, MATRIX_AGENTS } from "./args.ts";

export type RealAgent = Exclude<Agent, "scripted">;
export const REAL_AGENTS: readonly RealAgent[] = MATRIX_AGENTS;

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The folders (and files) each agent keeps its login, config and sessions in. The sandbox never
 * binds these writable: it binds throwaway copies at these paths (stageState).
 */
export function stateDirs(agent: RealAgent, env: Env): string[] {
  const home = env.HOME;
  if (!home || !isAbsolute(home))
    throw new Error("The agent's environment needs an absolute HOME.");
  const xdg = (k: string, fallback: string) => {
    const v = env[k];
    return v && isAbsolute(v) ? v : join(home, fallback);
  };
  switch (agent) {
    case "claude":
      return [
        join(home, ".claude"),
        join(home, ".claude.json"),
        join(home, ".cache/claude"),
        join(home, ".local/state/claude"),
      ];
    case "opencode":
      return [
        join(xdg("XDG_DATA_HOME", ".local/share"), "opencode"),
        join(xdg("XDG_CACHE_HOME", ".cache"), "opencode"),
        join(xdg("XDG_CONFIG_HOME", ".config"), "opencode"),
        join(xdg("XDG_STATE_HOME", ".local/state"), "opencode"),
      ];
  }
}

/** A copy bound at a real path: `from` is the throwaway copy, `to` the path the agent sees. */
export interface Bind {
  readonly from: string;
  readonly to: string;
}

/**
 * What of one state path an agent needs to log in and start: `files` of a folder, or the file
 * itself (`file`), minus the top-level JSON keys in `drop`. Nothing else is copied: no hooks,
 * settings, skills, agents, memory, plugins or session history of the user's own sessions.
 */
interface Needs {
  readonly files?: readonly string[];
  /** Folders copied whole (installed packages and binaries the agent would fetch again). */
  readonly dirs?: readonly string[];
  readonly drop?: readonly string[];
}

// In the order of stateDirs. Claude: the login is ~/.claude/.credentials.json and the account
// is in ~/.claude.json, whose per-project history and MCP servers stay behind. OpenCode: its
// logins (data folder) and its provider config (`opencode.json`), not its
// session database, plugins or installed packages.
const NEEDS: Record<RealAgent, readonly Needs[]> = {
  claude: [
    { files: [".credentials.json"] },
    { drop: ["projects", "mcpServers"] },
    {},
    {},
  ],
  // OpenCode also needs the packages it installed (config node_modules, the cache's bin): a
  // start without them fetches them from the network on every turn and a local run times out.
  opencode: [
    { files: ["auth.json", "mcp-auth.json"] },
    { dirs: ["bin", "node_modules"] },
    {
      files: [
        "opencode.json",
        "opencode.jsonc",
        "package.json",
        "package-lock.json",
      ],
      dirs: ["node_modules"],
    },
    {},
  ],
};

/**
 * Throwaway copies of the agent's state paths under `stageRoot`, holding only what stateNeeds
 * lists, one bind each. A path the user has none of gets an empty folder (a file: nothing).
 * Nothing is ever copied back: the caller deletes `stageRoot` after the run.
 */
export function stageState(
  agent: RealAgent,
  env: Env,
  stageRoot: string,
): Bind[] {
  mkdirSync(stageRoot, { recursive: true, mode: 0o700 });
  const binds: Bind[] = [];
  for (const [i, real] of stateDirs(agent, env).entries()) {
    const copy = join(stageRoot, String(i));
    const need = NEEDS[agent][i] ?? {};
    let at: ReturnType<typeof statSync> | null = null;
    try {
      at = statSync(real);
    } catch {}
    // A path the user has none of is not bound: bwrap cannot create its parents on the
    // read-only filesystem, and the agent could not use a folder it was never meant to find.
    if (!at) continue;
    if (at.isFile()) {
      const text = readText(real);
      if (text === null) continue;
      writeFileSync(copy, dropKeys(text, need.drop ?? []), { mode: 0o600 });
    } else {
      mkdirSync(copy, { recursive: true, mode: 0o700 });
      for (const f of need.files ?? []) {
        try {
          copyFileSync(join(real, f), join(copy, f));
          chmodSync(join(copy, f), 0o600);
        } catch {}
      }
      for (const d of need.dirs ?? []) {
        try {
          copyTree(join(real, d), join(copy, d));
        } catch {}
      }
    }
    binds.push({ from: copy, to: real });
  }
  return binds;
}

/** Every stage folder is named with this prefix and its owner's pid: `<prefix><pid>-<random>`. */
export const STAGE_PREFIX = "bardo-playtest-state-";

const live = new Set<string>();
let hooked = false;

function removeAll(): void {
  for (const d of live) rmSync(d, { recursive: true, force: true });
  live.clear();
}

/**
 * A new private (0700) stage folder in the host's temporary folder, deleted when the process
 * exits or gets SIGINT, SIGTERM or SIGHUP (exit code 128 plus the signal number). SIGKILL
 * cannot be caught: sweepStaleStages removes what it leaves at the next start.
 */
export function createStageRoot(tmp: string = tmpdir()): string {
  const dir = mkdtempSync(join(tmp, `${STAGE_PREFIX}${process.pid}-`));
  live.add(dir);
  if (!hooked) {
    hooked = true;
    process.once("exit", removeAll);
    for (const [name, n] of [
      ["SIGINT", 2],
      ["SIGTERM", 15],
      ["SIGHUP", 1],
    ] as const)
      process.once(name, () => {
        removeAll();
        process.exit(128 + n);
      });
  }
  return dir;
}

export function removeStageRoot(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
  live.delete(dir);
}

/**
 * Deletes the stage folders in `tmp` whose owning process is gone: only names with the prefix
 * and a pid, only folders this user owns, never one whose process still runs.
 */
export function sweepStaleStages(
  tmp: string = tmpdir(),
  alive: (pid: number) => boolean = pidAlive,
): void {
  const uid = process.getuid?.();
  let names: string[];
  try {
    names = readdirSync(tmp);
  } catch {
    return;
  }
  for (const name of names) {
    const m = new RegExp(`^${STAGE_PREFIX}(\\d+)-`).exec(name);
    if (!m) continue;
    const path = join(tmp, name);
    try {
      const st = lstatSync(path);
      if (!st.isDirectory() || (uid !== undefined && st.uid !== uid)) continue;
      if (alive(Number(m[1]))) continue;
      rmSync(path, { recursive: true, force: true });
    } catch {}
  }
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Copies the folder `from` to `to`, self-contained: a link that resolves to a place inside
 * `from` becomes a relative link to the same place in the copy; a link that points outside it
 * (or nowhere) is left out, so the copy never reaches back into the user's folders.
 */
export function copyTree(from: string, to: string): void {
  const root = realpathSync(from);
  const walk = (src: string, dst: string): void => {
    const st = lstatSync(src);
    if (st.isSymbolicLink()) {
      let target: string;
      try {
        target = realpathSync(src);
      } catch {
        return;
      }
      if (target !== root && !target.startsWith(`${root}/`)) return;
      symlinkSync(
        relative(dirname(dst), join(to, relative(root, target))) || ".",
        dst,
      );
    } else if (st.isDirectory()) {
      mkdirSync(dst, { recursive: true, mode: 0o700 });
      for (const n of readdirSync(src)) walk(join(src, n), join(dst, n));
    } else if (st.isFile()) {
      copyFileSync(src, dst);
    }
  };
  walk(root, to);
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function dropKeys(text: string, drop: readonly string[]): string {
  if (drop.length === 0) return text;
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    for (const k of drop) delete o[k];
    return JSON.stringify(o);
  } catch {
    return "{}";
  }
}

/**
 * What else the sandbox hides from one agent: every other agent's state (logins, sessions,
 * configs: no agent reads another's credentials). Never a path that holds, or lies in, the
 * agent's own state.
 */
export function agentHiddenPaths(agent: RealAgent, env: Env): string[] {
  const own = stateDirs(agent, env);
  const others = REAL_AGENTS.filter((a) => a !== agent).flatMap((a) =>
    stateDirs(a, env),
  );
  const overlaps = (p: string) =>
    own.some((o) => p === o || p.startsWith(`${o}/`) || o.startsWith(`${p}/`));
  return [...new Set(others)].filter((p) => !overlaps(p));
}

/**
 * A path mounted after the writable binds, so it holds even inside the run folder or the
 * agent's state: an empty read-only folder or file in its place, or the path as it is but
 * read-only.
 */
export interface Sealed {
  readonly path: string;
  /**
   * empty-dir: an empty read-only folder; empty-file: an empty read-only file; read-only: the
   * path as it is, read-only; scratch-dir: a fresh empty writable folder for this turn only, so
   * nothing written there outlives the turn (for a tool that must write its own folder);
   * pinned: the path bound onto itself, writable, so it cannot be renamed or replaced (the
   * campaign: a replaced folder would come back without its seals, re-review F5).
   */
  readonly as:
    | "empty-dir"
    | "empty-file"
    | "read-only"
    | "scratch-dir"
    | "pinned";
}

/**
 * The campaign paths the agents load configuration from (hooks, MCP servers, plugins, settings),
 * and .git, whose config git runs commands from. Sealed, the agent can neither plant one nor
 * have one read.
 */
const CAMPAIGN_CONFIG = {
  // OpenCode also loads skills from .claude/skills and .agents/skills.
  dirs: [".agents", ".claude", ".opencode"],
  files: [".mcp.json"],
  readOnly: [".git"],
} as const;

/**
 * What the sandbox seals for one agent: the campaign's config paths, for every agent, since any
 * of them could plant a hook, plugin or server for another tool or its own next turn; for
 * OpenCode its permission file read-only and its other config names empty (it could approve
 * itself).
 */
export function sealedPaths(agent: RealAgent, campaign: string): Sealed[] {
  const inCampaign: Sealed[] = [
    { path: campaign, as: "pinned" },
    // the run's shim (beside the campaign), which the harness runs on the host after each turn
    { path: join(dirname(campaign), "bin"), as: "read-only" },
    ...CAMPAIGN_CONFIG.dirs.map((d) => ({
      path: join(campaign, d),
      as: "empty-dir" as const,
    })),
    ...CAMPAIGN_CONFIG.files.map((f) => ({
      path: join(campaign, f),
      as: "empty-file" as const,
    })),
    ...CAMPAIGN_CONFIG.readOnly.map((f) => ({
      path: join(campaign, f),
      as: "read-only" as const,
    })),
  ];
  if (agent === "opencode")
    return [
      // OpenCode writes .opencode/.gitignore when it starts, so its folder cannot be read-only:
      // a scratch folder each turn, loaded empty, gone before the next turn starts.
      ...inCampaign.map((x) =>
        x.path === join(campaign, ".opencode")
          ? { path: x.path, as: "scratch-dir" as const }
          : x,
      ),
      { path: join(campaign, "opencode.json"), as: "read-only" },
      ...["opencode.jsonc", ".opencode.json"].map((f) => ({
        path: join(campaign, f),
        as: "empty-file" as const,
      })),
    ];
  return inCampaign;
}

/** A path the sandbox hides: an empty tmpfs over a folder, /dev/null over anything else. */
export interface Hidden {
  readonly path: string;
  readonly kind: "dir" | "file";
}

/** What is at `path`: its real path and whether it is a folder, or null when nothing is. */
export type Inspect = (
  path: string,
) => { readonly real: string; readonly kind: "dir" | "file" } | null;

const inspectHost: Inspect = (path) => {
  try {
    const real = realpathSync(path);
    return { real, kind: statSync(real).isDirectory() ? "dir" : "file" };
  } catch {
    return null;
  }
};

/** Host control sockets: whoever can connect to them can run a process outside the sandbox. */
const HOST_SOCKETS = (uid: number) => [
  `/run/user/${uid}`, // the user's systemd manager and D-Bus session bus (systemd-run --user)
  "/run/dbus",
  "/var/run/dbus",
  "/run/docker.sock",
  "/var/run/docker.sock",
  "/run/containerd",
  "/var/run/containerd",
  "/run/WSL", // WSL interop: runs Windows programs outside the sandbox
  "/mnt/wslg", // WSLg: another copy of the user's runtime folder, D-Bus and systemd included
];

/** Private files under HOME that no game needs: keys and other tools' logins. */
const PRIVATE_HOME = [
  ".ssh",
  ".gnupg",
  ".aws",
  ".config/gh",
  ".config/gcloud",
  ".kube",
  ".docker",
  ".netrc",
  "bardo-evaluation",
];

/**
 * What the sandbox hides, when it exists: the host's control sockets, private files under
 * HOME, the agent's own extra paths (agentHiddenPaths), and `privateDirs` (the checkout's private/, which holds the run folder: the run
 * folder is bound back after). Each real path once (/var/run is often /run).
 */
export function hiddenPaths(opts: {
  readonly home: string;
  readonly uid: number;
  readonly privateDirs: readonly string[];
  readonly agentPaths?: readonly string[];
  readonly inspect?: Inspect;
}): Hidden[] {
  const inspect = opts.inspect ?? inspectHost;
  const seen = new Set<string>();
  const out: Hidden[] = [];
  for (const p of [
    ...HOST_SOCKETS(opts.uid),
    ...PRIVATE_HOME.map((f) => join(opts.home, f)),
    ...(opts.agentPaths ?? []),
    ...opts.privateDirs,
  ]) {
    const at = inspect(p);
    if (!at || at.real === "/" || seen.has(at.real)) continue;
    seen.add(at.real);
    out.push({ path: at.real, kind: at.kind });
  }
  return out;
}

/** `inv` run inside bubblewrap. */
export function sandboxed(
  inv: Invocation,
  opts: {
    readonly bwrap: string;
    /** Writable: the run folder (the campaign, the shim, the outputs). */
    readonly runDir: string;
    /** Also writable: throwaway copies of the agent's own state (see stageState). */
    readonly writable: readonly Bind[];
    /** Hidden (see hiddenPaths), before the run folder and the state are bound back. */
    readonly hide: readonly Hidden[];
    /** Sealed (see sealedPaths), after them. */
    readonly sealed?: readonly Sealed[];
    /**
     * An empty read-only file outside the run folder, bound over each sealed file (/dev/null
     * there cannot be opened: the sandbox mounts it without devices).
     */
    readonly emptyFile?: string;
  },
): Invocation {
  if (!isAbsolute(opts.runDir) || opts.runDir === "/")
    throw new Error(`Bad run folder for the sandbox: ${opts.runDir}`);
  const empty = opts.emptyFile;
  if (
    opts.sealed?.some((x) => x.as === "empty-file") &&
    (!empty ||
      !isAbsolute(empty) ||
      empty === opts.runDir ||
      empty.startsWith(`${opts.runDir}/`))
  )
    throw new Error(
      "Sealing a file needs an empty file outside the run folder (emptyFile).",
    );
  return {
    cmd: opts.bwrap,
    args: [
      "--ro-bind",
      "/",
      "/",
      "--dev",
      "/dev",
      "--proc",
      "/proc",
      "--tmpfs",
      "/tmp",
      ...opts.hide.flatMap((h) =>
        h.kind === "dir"
          ? ["--tmpfs", h.path]
          : ["--ro-bind", "/dev/null", h.path],
      ),
      // After the tmpfs mounts, so a run folder under /tmp (the harness's own tests) or under a
      // hidden private/ stays visible, and so does the agent's own state.
      "--bind",
      opts.runDir,
      opts.runDir,
      ...opts.writable.flatMap((b) => ["--bind-try", b.from, b.to]),
      ...(opts.sealed ?? []).flatMap((x) =>
        x.as === "pinned"
          ? ["--bind", x.path, x.path]
          : x.as === "scratch-dir"
            ? ["--tmpfs", x.path]
            : x.as === "empty-dir"
              ? ["--tmpfs", x.path, "--remount-ro", x.path]
              : x.as === "empty-file"
                ? ["--ro-bind", empty as string, x.path]
                : ["--ro-bind-try", x.path, x.path],
      ),
      "--unshare-pid",
      "--die-with-parent",
      "--chdir",
      inv.cwd,
      "--",
      inv.cmd,
      ...inv.args,
    ],
    cwd: inv.cwd,
    env: { ...inv.env, TMPDIR: "/tmp" },
  };
}

export type BwrapLookup =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string };

/** bwrap on PATH, on Linux; otherwise why a real-agent run cannot start. */
export function findBwrap(
  env: Env,
  platform: string = process.platform,
  exists: (path: string) => boolean = existsSync,
): BwrapLookup {
  if (platform !== "linux")
    return {
      ok: false,
      error: `Real agents run only inside bubblewrap, which needs Linux (this is ${platform}). Use --agent scripted here.`,
    };
  for (const dir of (env.PATH ?? "").split(":")) {
    if (!dir || !isAbsolute(dir)) continue;
    const p = join(dir, "bwrap");
    if (exists(p)) return { ok: true, path: p };
  }
  return {
    ok: false,
    error:
      "Real agents run only inside bubblewrap (bwrap), which is not on PATH. Install it (for example `apt install bubblewrap`), or use --agent scripted.",
  };
}
