// Runs an agent (or one bardo command) as its own process group, with a timeout, and leaves
// nothing behind: when the process exits or times out, its whole group is killed, and so is
// any process still carrying the run's marker in its environment (one that left the group).
import { spawn } from "node:child_process";
import {
  accessSync,
  constants,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";

/** The environment variable every process of a run carries; its value is the run folder. */
export const MARKER = "BARDO_PLAYTEST_RUN";

export interface Invocation {
  readonly cmd: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
}

export interface Finished {
  readonly code: number | null;
  readonly signal: string | null;
  readonly timedOut: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly ms: number;
  /**
   * On a timeout: the command line of a process of the run that matched `watch` while the run
   * was still going (a `bardo` command that hung, say); null when none did or nothing timed out.
   */
  readonly watched: string | null;
}

const kill = (pid: number, signal: NodeJS.Signals) => {
  try {
    process.kill(pid, signal);
    return true;
  } catch {
    return false; // already gone
  }
};

/**
 * The program to spawn for `name`, or null. Windows looks in the child's working folder (the
 * campaign) before PATH, so there it is the full path of an .exe in an absolute PATH folder.
 */
export function executable(
  name: string,
  path: string | undefined,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const windows = platform === "win32";
  const file = windows ? `${name}.exe` : name;
  for (const dir of (path ?? "").split(delimiter)) {
    // elsewhere a relative folder of PATH is the player's own choice, as spawn reads it
    if (dir === "" || (windows && !isAbsolute(dir))) continue;
    const full = join(dir, file);
    try {
      accessSync(full, constants.X_OK);
      return full;
    } catch {
      // not here
    }
  }
  return null;
}

/** Pids of live processes (other than this one) whose environment holds `MARKER=value`. */
export function markedProcesses(value: string): number[] {
  if (process.platform !== "linux") return [];
  const needle = `\0${MARKER}=${value}\0`;
  const out: number[] = [];
  let entries: string[];
  try {
    entries = readdirSync("/proc");
  } catch {
    return [];
  }
  for (const name of entries) {
    if (!/^\d+$/.test(name) || Number(name) === process.pid) continue;
    try {
      const env = `\0${readFileSync(`/proc/${name}/environ`, "latin1")}`;
      if (env.includes(needle)) out.push(Number(name));
    } catch {
      // gone, or not ours
    }
  }
  return out;
}

/** The command line of the first live process marked `value` that matches `watch`, or null. */
export function watchedProcess(value: string, watch: RegExp): string | null {
  for (const pid of markedProcesses(value)) {
    try {
      const line = readFileSync(`/proc/${pid}/cmdline`, "latin1")
        .split("\0")
        .join(" ")
        .trim();
      if (watch.test(line)) return line;
    } catch {
      // gone
    }
  }
  return null;
}

/** The most an agent may print in one run, in characters. */
export const MAX_OUTPUT = 32 * 1024 * 1024;

// Processes running now, so an interrupted harness can kill them on its way out.
const active = new Map<number, string | null>();

/** Kills every running process tree (the playtest harness and `bardo play` call it on SIGINT, SIGTERM or SIGHUP). */
export function killActive() {
  for (const [pid, marker] of active) killAll(pid, marker);
}

/** Kills the process group of `pid` and every process marked with `marker`. */
export function killAll(pid: number | undefined, marker: string | null) {
  if (pid !== undefined) kill(-pid, "SIGKILL");
  if (marker !== null)
    for (const p of markedProcesses(marker)) kill(p, "SIGKILL");
}

/**
 * Runs `inv` with stdin from /dev/null. On timeout the group gets SIGTERM, then SIGKILL 3 s
 * later. After the main process exits, its group and every marked process are killed.
 */
export function run(
  inv: Invocation,
  timeoutMs: number,
  files?: { stdout: string; stderr: string },
  /** Looked for among the run's processes at the moment of a timeout (see Finished.watched). */
  watch?: RegExp,
): Promise<Finished> {
  const started = Date.now();
  const marker = inv.env[MARKER] ?? null;
  // not found: a path that does not exist, so spawn reports it and never searches the campaign
  const cmd =
    process.platform !== "win32" || isAbsolute(inv.cmd)
      ? inv.cmd
      : (executable(
          inv.cmd,
          // Windows reads the name of this variable in any case
          Object.entries(inv.env).find(
            ([k]) => k.toUpperCase() === "PATH",
          )?.[1],
        ) ?? join(dirname(process.execPath), "missing", inv.cmd));
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, [...inv.args], {
      cwd: inv.cwd,
      env: { ...inv.env },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true, // its own process group, so the whole tree can be killed
    });
    if (child.pid !== undefined) active.set(child.pid, marker);
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let exited: { code: number | null; signal: string | null } | null = null;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    // an agent's output is held in memory: past the cap the run is stopped
    let flooded = false;
    const take = (keep: (d: string) => void) => (d: string) => {
      if (flooded) return;
      if (stdout.length + stderr.length + d.length <= MAX_OUTPUT)
        return keep(d);
      flooded = true;
      stderr += "\nThe output passed the size limit, so the run was stopped.\n";
      killAll(child.pid, marker);
      // Windows has no process groups: killAll reaches nothing there
      child.kill("SIGKILL");
    };
    child.stdout.on(
      "data",
      take((d) => {
        stdout += d;
      }),
    );
    child.stderr.on(
      "data",
      take((d) => {
        stderr += d;
      }),
    );
    let hardKill: NodeJS.Timeout | undefined;
    let watched: string | null = null;
    const timer = setTimeout(() => {
      timedOut = true;
      // Before anything is signalled: after SIGTERM the command is gone.
      if (watch && marker !== null) watched = watchedProcess(marker, watch);
      if (child.pid !== undefined) kill(-child.pid, "SIGTERM");
      hardKill = setTimeout(() => killAll(child.pid, marker), 3000);
      hardKill.unref();
    }, timeoutMs);
    let closeTimer: NodeJS.Timeout | undefined;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      // Once finished, the marker belongs to no run of ours: a later SIGKILL by marker could hit another.
      if (hardKill) clearTimeout(hardKill);
      if (closeTimer) clearTimeout(closeTimer);
      killAll(child.pid, marker);
      if (child.pid !== undefined) active.delete(child.pid);
      try {
        if (files) {
          writeFileSync(files.stdout, stdout);
          writeFileSync(files.stderr, stderr);
        }
      } catch (e) {
        reject(e);
        return;
      }
      resolve({
        code: exited?.code ?? null,
        signal: exited?.signal ?? null,
        timedOut,
        stdout,
        stderr,
        ms: Date.now() - started,
        watched,
      });
    };
    child.on("error", (e) => {
      stderr += `${e.message}\n`;
      exited = { code: null, signal: null };
      finish();
    });
    child.on("exit", (code, signal) => {
      exited = { code, signal };
      // A leftover descendant may hold the pipes open: kill the group so they close.
      killAll(child.pid, marker);
      closeTimer = setTimeout(finish, 2000);
    });
    child.on("close", () => {
      if (exited === null) exited = { code: child.exitCode, signal: null };
      finish();
    });
  });
}
