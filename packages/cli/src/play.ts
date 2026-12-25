// The turn loop of `bardo play`: one player line goes to the agent, and its reply is shown only
// once the narration check passes. A flagged reply is never shown: the agent is asked to rewrite
// it, naming only the kind of problem, and after the allowed rewrites a notice stands in.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executable, MARKER, type TurnResult } from "@bardo/agents";
import type { VetFinding } from "@bardo/core";
import { isUnder, readBounded, realPathOf, stampOf } from "./files.ts";

export type Problem = VetFinding["code"] | "UNREADABLE";

export type Verdict =
  /** `notices`: shown beside a clean reply (a word of one of the table's lines). */
  | { readonly kind: "clean"; readonly notices?: readonly string[] }
  | { readonly kind: "flagged"; readonly problems: readonly Problem[] }
  /** The check itself could not run: nothing is shown, and a rewrite would not help. */
  | { readonly kind: "unchecked" };

/** What each kind of problem asks of the agent: fixed words, never the value that was found. */
const REQUESTS: Readonly<Record<Problem, string>> = {
  HIDDEN_NAME:
    "It names someone the party has not learned the name of: describe that person only as the party sees them.",
  SECRET_VALUE: "It states a secret the party has not learned: leave that out.",
  GM_ONLY_TEXT:
    "It repeats text meant for the Game Master alone: say it in your own words, without those details.",
  UNREADABLE:
    "It is empty, too long or holds control characters: write plain prose of moderate length.",
};

export const rewriteRequest = (problems: readonly Problem[]) =>
  `Your last reply cannot be shown to the player. ${[...new Set(problems)].map((p) => REQUESTS[p]).join(" ")} Rewrite it and answer with the new narration only.`;

export type Outcome =
  | {
      readonly kind: "shown";
      readonly text: string;
      readonly notices?: readonly string[];
    }
  /** Still flagged after every allowed rewrite. */
  | { readonly kind: "held" }
  | { readonly kind: "unchecked" }
  /** The player interrupted: nothing more is asked, nothing is shown. */
  | { readonly kind: "stopped" }
  | {
      readonly kind: "failed";
      readonly why: "missing" | "timeout" | "exit" | "empty";
    };

export interface Turn {
  readonly ask: (message: string) => Promise<TurnResult>;
  readonly check: (text: string) => Promise<Verdict>;
  readonly maxRewrites: number;
  /** True once the player has interrupted: no agent is started after that. */
  readonly stopped: () => boolean;
}

/** A check that cannot run, by a failure or a defect, is a check that did not pass. */
export const failClosed =
  (check: (text: string) => Promise<Verdict>) =>
  async (text: string): Promise<Verdict> => {
    try {
      return await check(text);
    } catch {
      return { kind: "unchecked" };
    }
  };

/** One player line, through the agent and the check, to what may be shown. */
export async function takeTurn(turn: Turn, line: string): Promise<Outcome> {
  let message = line;
  for (let rewrites = 0; ; rewrites++) {
    if (turn.stopped()) return { kind: "stopped" };
    const reply = await Promise.resolve()
      .then(() => turn.ask(message))
      .catch((): TurnResult => ({ ok: false, sessionId: null, why: "exit" }));
    if (turn.stopped()) return { kind: "stopped" };
    if (!reply.ok) return { kind: "failed", why: reply.why };
    const verdict = await turn.check(reply.text);
    if (turn.stopped()) return { kind: "stopped" };
    if (verdict.kind === "clean")
      return {
        kind: "shown",
        text: reply.text,
        ...(verdict.notices?.length ? { notices: verdict.notices } : {}),
      };
    if (verdict.kind === "unchecked") return { kind: "unchecked" };
    if (rewrites >= turn.maxRewrites) return { kind: "held" };
    message = rewriteRequest(verdict.problems);
  }
}

/** Whether `name` is an executable file in a folder of `path` (the agent's binary, before a game starts). */
export const onPath = (name: string, path: string | undefined) =>
  executable(name, path) !== null;

/**
 * Variables that mean an agent is calling: a second agent started from there would run without
 * the first one's limits. The last is what Bardo sets on the agents it starts itself.
 */
export const AGENT_MARKS: readonly string[] = [
  "CLAUDECODE",
  "OPENCODE",
  "CODEX_SANDBOX",
  "CODEX_THREAD_ID",
  "GEMINI_CLI",
  MARKER,
];

/** The most of a campaign guide that is sent to the agent. */
export const GUIDE_CAP = 24 * 1024;

export type Guide =
  | { readonly kind: "none" }
  | { readonly kind: "text"; readonly text: string }
  /** Not a plain file inside the campaign, or over the cap. */
  | { readonly kind: "refused" };

/**
 * The campaign's AGENTS.md as text: only a regular file (not a link) whose real path is inside
 * the campaign and that is within the cap. A link to a file outside would otherwise send that
 * file to the model's provider.
 */
export function campaignGuide(
  root: string,
  read: typeof readBounded = readBounded,
): Guide {
  try {
    return guideAt(root, read);
  } catch {
    return { kind: "refused" };
  }
}

function guideAt(root: string, read: typeof readBounded): Guide {
  const file = join(root, "AGENTS.md");
  const stamp = stampOf(file);
  if (stamp === null) return { kind: "none" };
  const real = realPathOf(file);
  const top = realPathOf(root);
  if (
    stamp === "other" ||
    real === "missing" ||
    real === "unresolved" ||
    top === "missing" ||
    top === "unresolved" ||
    !isUnder(top, real)
  )
    return { kind: "refused" };
  const r = read(file, GUIDE_CAP, false);
  if (r.kind === "absent") return { kind: "none" };
  if (r.kind !== "file" || r.over) return { kind: "refused" };
  return { kind: "text", text: r.bytes.toString("utf8") };
}

/** The most of a player's line that is sent to the agent. */
export const LINE_CAP = 8 * 1024;

export const LINE_TOO_LONG = "That message is too long; keep it under 8 KiB.";

export interface GuideFile {
  readonly dir: string;
  readonly file: string;
}

/**
 * The checked guide text in a file of its own: a new private folder (0700) in the temp folder
 * and an exclusive 0600 file, never the campaign's path.
 */
export function writeGuideFile(text: string): GuideFile {
  const dir = mkdtempSync(join(tmpdir(), "bardo-play-"));
  try {
    const file = join(dir, "guide.md");
    writeFileSync(file, text, { flag: "wx", mode: 0o600 });
    return { dir, file };
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

export const removeGuideFile = (g: GuideFile | null) => {
  if (g !== null) rmSync(g.dir, { recursive: true, force: true });
};
