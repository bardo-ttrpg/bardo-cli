import { createInterface } from "node:readline";
import {
  killActive,
  PLAY_AGENTS,
  type PlayAgent,
  playTurn,
} from "@bardo/agents";
import { Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { bardoError } from "../errors.ts";
import { emitPlay, emitPlayNotice, emitPrompt } from "../output.ts";
import {
  AGENT_MARKS,
  campaignGuide,
  failClosed,
  type GuideFile,
  LINE_CAP,
  LINE_TOO_LONG,
  onPath,
  type Problem,
  removeGuideFile,
  takeTurn,
  type Verdict,
  writeGuideFile,
} from "../play.ts";
import { checkDraft } from "./narration.ts";
import { bardo, open, opt, run } from "./shared.ts";

const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

const HELD =
  "Bardo held back the Game Master's last reply, because it said something your character does not know. Ask again, or try something else.";
const FAILED = {
  missing: "could not be started",
  timeout: "timed out",
  exit: "stopped with an error",
  empty: "sent no reply",
} as const;

const chooseAgent = (given: PlayAgent | null) =>
  Effect.gen(function* () {
    const installed = PLAY_AGENTS.filter((a) => onPath(a, process.env.PATH));
    if (given !== null) {
      if (installed.includes(given)) return given;
      return yield* bardoError(
        "USAGE",
        `${given} is not installed or not on PATH.`,
        "Install it, or pick another with --agent opencode|claude|codex.",
      );
    }
    const [only, ...others] = installed;
    if (only === undefined)
      return yield* bardoError(
        "USAGE",
        "No coding agent found. Bardo plays through OpenCode, Claude Code (claude) or Codex (codex).",
        "Install one of them, then run bardo play again.",
      );
    if (others.length > 0)
      return yield* bardoError(
        "USAGE",
        `More than one coding agent is installed: ${installed.join(", ")}.`,
        `Choose one: bardo play --agent ${installed.join("|")}.`,
      );
    emitPlay(`Playing with ${only}.`);
    return only;
  });

const problemsOf = (codes: readonly Problem[]) => [...new Set(codes)];

export const play = Command.make(
  "play",
  {
    agent: Flag.Literals("agent", PLAY_AGENTS).pipe(
      Flag.withDescription(
        "The coding agent that runs the game: opencode, claude (Claude Code) or codex (default: the one installed, if only one is)",
      ),
      Flag.optional,
    ),
    model: Flag.String("model").pipe(
      Flag.withDescription(
        "The model to pass to the agent (default: the agent's own)",
      ),
      Flag.optional,
    ),
    maxRewrites: Flag.Int("max-rewrites").pipe(
      Flag.withDescription(
        "How many times a flagged reply goes back to the agent to be rewritten before a notice is shown instead (default 3)",
      ),
      Flag.withDefault(3),
    ),
    timeout: Flag.Int("timeout").pipe(
      Flag.withDescription(
        "Seconds the agent has for one turn before it is stopped (default 1200)",
      ),
      Flag.withDefault(1200),
    ),
  },
  (input) =>
    run(
      Effect.gen(function* () {
        const root = yield* bardo;
        if (root.json)
          return yield* bardoError(
            "USAGE",
            "play is a conversation: it has no --json output.",
          );
        // Node's timers hold at most 2^31-1 ms: a longer one fires at once
        if (
          input.maxRewrites < 0 ||
          input.timeout < 1 ||
          input.timeout > 2_147_483
        )
          return yield* bardoError(
            "USAGE",
            "--max-rewrites is 0 or more, and --timeout is 1 to 2147483 seconds.",
          );
        if (AGENT_MARKS.some((k) => process.env[k] !== undefined))
          return yield* bardoError(
            "USAGE",
            "play starts an agent of its own, so it does not run inside a coding agent.",
            "Run bardo play yourself, in a terminal.",
          );
        const agent = yield* chooseAgent(opt(input.agent));
        const store = yield* open;
        const found = agent === "claude" ? campaignGuide(store.root) : null;
        if (found?.kind === "refused")
          return yield* bardoError(
            "USAGE",
            "AGENTS.md must be a regular file inside the campaign folder, not a link, and under 24 KiB. Bardo will not send anything else to the agent.",
            "Fix or remove AGENTS.md (bardo guide --write makes it again), then run bardo play again.",
          );
        const guideText = found?.kind === "text" ? found.text : null;
        let guideFile: GuideFile | null = null;
        const verdictOf = (text: string) =>
          checkDraft(text).pipe(
            Effect.map((c): Verdict => {
              if (c.kind === "clean")
                return {
                  kind: "clean",
                  notices: c.warnings.map((w) => w.message),
                };
              return {
                kind: "flagged",
                problems:
                  c.kind === "unreadable"
                    ? ["UNREADABLE"]
                    : problemsOf(c.findings.map((f) => f.code)),
              };
            }),
          );
        const services =
          yield* Effect.context<
            Effect.Services<ReturnType<typeof verdictOf>>
          >();
        const check = failClosed((text) =>
          Effect.runPromiseWith(services)(verdictOf(text)),
        );
        const model = opt(input.model);
        let sessionId: string | null = null;
        let stopped = false;
        const ask = async (line: string) => {
          if (stopped) return { ok: false, sessionId, why: "exit" } as const;
          const r = await playTurn({
            agent,
            line,
            sessionId,
            model,
            cwd: store.root,
            env: process.env,
            guideFile: guideFile?.file ?? null,
            timeoutMs: input.timeout * 1000,
          });
          sessionId = r.sessionId;
          return r;
        };

        const rl = createInterface({ input: process.stdin });
        const onInterrupt = () => {
          stopped = true;
          process.exitCode = 130;
          killActive();
          rl.close();
        };
        for (const signal of SIGNALS) process.once(signal, onInterrupt);
        const lines = rl[Symbol.asyncIterator]();
        const session = async () => {
          if (guideText !== null) guideFile = writeGuideFile(guideText);
          while (!stopped) {
            if (process.stdin.isTTY) emitPrompt("> ");
            const next = await lines.next();
            if (next.done) break;
            const line = next.value.trim();
            if (line === "") continue;
            if (Buffer.byteLength(line) > LINE_CAP) {
              emitPlay(LINE_TOO_LONG);
              continue;
            }
            const out = await takeTurn(
              {
                ask,
                check,
                maxRewrites: input.maxRewrites,
                stopped: () => stopped,
              },
              line,
            );
            if (stopped || out.kind === "stopped") break;
            if (out.kind === "shown") {
              emitPlay(out.text);
              for (const n of out.notices ?? []) emitPlayNotice(n);
            } else if (out.kind === "held") emitPlay(HELD);
            else if (out.kind === "unchecked") {
              emitPlay(
                "Bardo could not check the Game Master's reply, so it is not shown.",
              );
              emitPlayNotice(
                "The narration check failed: run bardo check, then try again.",
              );
            } else
              emitPlayNotice(
                `The ${agent} agent did not answer: it ${FAILED[out.why]}.`,
              );
          }
        };
        yield* Effect.promise(session).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              removeGuideFile(guideFile);
              for (const signal of SIGNALS) process.off(signal, onInterrupt);
              rl.close();
              killActive();
            }),
          ),
        );
        return {
          command: "play",
          revision: (yield* store.state).revision,
          data: { ended: true },
          warnings: [],
          text: "Session ended.",
        };
      }),
      { gm: true },
    ),
).pipe(
  Command.withDescription(
    "Play in this campaign through the agent, one turn at a time: each reply is checked for hidden names and secrets before you see it",
  ),
);
