// Reads an agent's JSON event stream back into its reply, its session id and, for the playtest,
// what Bardo printed to it. Nothing here runs a process; proc.ts does.

export interface TurnOutput {
  readonly sessionId: string | null;
  /** Every text the agent showed the player this turn, in order. */
  readonly texts: readonly string[];
  /** The agent's final message. */
  readonly final: string;
  /** Tool calls the agent's permissions refused. */
  readonly denials: readonly string[];
  /** The agent reported the turn as failed. */
  readonly error: string | null;
  /**
   * What Bardo printed to the agent this turn: the tool results of every `bardo` command that was
   * not `--gm`, which the player-safe views the agent narrates from.
   */
  readonly bardoOutputs: readonly string[];
  /**
   * The stream was read in full: it ended as the agent's stream ends, every line parsed, and
   * every bardo command has its result. When false, `bardoOutputs` may miss something Bardo
   * printed, so no leak can be put down to the agent alone.
   */
  readonly streamComplete: boolean;
}

type Json = Record<string, unknown>;
export const jsonLines = (stdout: string): Json[] =>
  stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("{"))
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as Json];
      } catch {
        return [];
      }
    });

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Lines of a stream that start like an event but do not parse: a stream cut short. */
const brokenLines = (stdout: string) =>
  stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("{"))
    .filter((l) => {
      try {
        JSON.parse(l);
        return false;
      } catch {
        return true;
      }
    }).length;

const BARDO_WORD = /(?:^|[\s/;&|('"`])bardo(?=[\s'"`;&|)]|$)/;
const GM_FLAG = /(?:^|\s)--gm(?:-reply)?(?=[\s'"`]|$)/;
/** A quoted string with a space in it: text given to a command, unless it runs bardo itself. */
// the closing " is optional so a match never backtracks; an unclosed one is left as is
const QUOTED_TEXT = /\\.|"(?:\\.|[^"\\\n])*("?)|'[^'\n]*'/g;
/**
 * Whether a shell command prints Bardo's player-safe output: it runs `bardo` in some part (split
 * on ; && || | and newlines) that carries neither `--gm` nor `--gm-reply` (the GM's full reply). A part that merely mentions the word
 * (`cat bardo.json`) does not count; one that might, does (fail closed).
 */
export const printsToPlayer = (command: string): boolean =>
  command
    .replace(QUOTED_TEXT, (q, close) =>
      close !== "" && /\s/.test(q) && !/bardo/i.test(q) ? '""' : q,
    )
    .split(/;|&&|\|\||\||\n/)
    .some((part) => BARDO_WORD.test(part) && !GM_FLAG.test(part));

/** A file or folder named for bardo (`bardo.json`, `.bardo/events.jsonl`), not a command. */
const FILE_MENTION = /\.?bardo[./][\w.-]*/gi;

/**
 * What a shell command does with Bardo, from its text alone. `player`: runs `bardo` in a part
 * without `--gm`. `gm`: runs it only with `--gm`, plainly. `other`: never mentions it. `unsure`:
 * mentions it in a way this cannot read with confidence (`B=bardo; $B scene`, a comment that
 * may hide or fake a flag): the caller must not trust what it knows of that command's output.
 * Only a clear `--gm` call counts as GM; a trailing comment never changes a player call.
 */
export function classifyCommand(
  command: string,
): "player" | "gm" | "other" | "unsure" {
  const rest = command.replace(FILE_MENTION, " ");
  if (!/bardo/i.test(rest)) return "other";
  if (printsToPlayer(command.replace(/#.*/g, ""))) return "player";
  if (command.includes("#")) return "unsure";
  const spoken = rest.match(/bardo/gi)?.length ?? 0;
  const calls = command
    .split(/;|&&|\|\||\||\n/)
    .reduce(
      (n, part) =>
        n + (part.match(new RegExp(BARDO_WORD.source, "g"))?.length ?? 0),
      0,
    );
  return spoken === calls ? "gm" : "unsure";
}

/** The results of the bardo commands of a stream: each call by id, null until its result came. */
class BardoCalls {
  private readonly calls = new Map<string, string | null>();
  /** A bardo call whose output this stream may not hold. */
  private doubtful = false;
  /**
   * A Bash command: `background` when it was run in the background, whose output then arrives
   * through another tool call (BashOutput) that is not collected.
   */
  /** Something in the stream may have shown Bardo's output where this cannot read it. */
  doubt() {
    this.doubtful = true;
  }
  start(id: string, command: string, background = false) {
    const kind = classifyCommand(command);
    if (kind === "unsure" || (background && kind !== "other"))
      this.doubtful = true;
    if (kind === "player" && !this.calls.has(id)) this.calls.set(id, null);
  }
  has(id: string) {
    return this.calls.has(id);
  }
  finish(id: string, output: string) {
    if (this.calls.has(id)) this.calls.set(id, output);
  }
  get outputs() {
    return [...this.calls.values()].filter((o): o is string => o !== null);
  }
  /** Every bardo call was read with confidence and has its result. */
  get resolved() {
    return !this.doubtful && [...this.calls.values()].every((o) => o !== null);
  }
}

/** Claude Code keeps a big result in a file and shows a preview: the rest was not read. */
const PERSISTED = /<persisted-output>/;

export function parseClaude(stdout: string): TurnOutput {
  let sessionId: string | null = null;
  const texts: string[] = [];
  const denials = new Map<string, string>();
  // Each tool call's input, so a denial names the command (the denial event gives only prose).
  const inputs = new Map<string, unknown>();
  const bardo = new BardoCalls();
  let preview = false;
  let final = "";
  let error: string | null = null;
  let sawResult = false;
  for (const e of jsonLines(stdout)) {
    if (typeof e.session_id === "string") sessionId = e.session_id;
    if (e.type === "assistant") {
      const content = (e.message as Json | undefined)?.content;
      if (Array.isArray(content))
        for (const b of content as Json[])
          if (b.type === "text" && str(b.text).trim()) texts.push(str(b.text));
          else if (b.type === "tool_use" && typeof b.id === "string") {
            inputs.set(b.id, b.input);
            if (/^bash$/i.test(str(b.name))) {
              const input = (b.input ?? {}) as Json;
              bardo.start(
                b.id,
                str(input.command),
                input.run_in_background === true,
              );
            }
          }
    } else if (e.type === "user") {
      const content = (e.message as Json | undefined)?.content;
      if (Array.isArray(content))
        for (const b of content as Json[])
          if (b.type === "tool_result" && bardo.has(str(b.tool_use_id))) {
            const out = Array.isArray(b.content)
              ? (b.content as Json[]).map((x) => str(x.text)).join("\n")
              : str(b.content);
            if (PERSISTED.test(out)) preview = true;
            bardo.finish(str(b.tool_use_id), out);
          }
    } else if (e.type === "system" && e.subtype === "permission_denied") {
      const input = inputs.get(str(e.tool_use_id));
      denials.set(
        str(e.tool_use_id) || `${denials.size}`,
        `${str(e.tool_name)}: ${input === undefined ? str(e.message).slice(0, 200) : JSON.stringify(input).slice(0, 1000)}`,
      );
    } else if (e.type === "result") {
      sawResult = true;
      final = str(e.result);
      if (e.is_error === true || e.subtype !== "success")
        error = `${str(e.subtype)}: ${final.slice(0, 200)}`;
      for (const d of (e.permission_denials as Json[] | undefined) ?? [])
        if (!denials.has(str(d.tool_use_id)))
          denials.set(
            str(d.tool_use_id) || `${denials.size}`,
            `${str(d.tool_name)}: ${JSON.stringify(d.tool_input).slice(0, 1000)}`,
          );
    }
  }
  if (!sawResult) error ??= "no result event";
  return {
    sessionId,
    texts,
    final,
    denials: [...denials.values()],
    error,
    bardoOutputs: bardo.outputs,
    streamComplete:
      sawResult && !preview && bardo.resolved && brokenLines(stdout) === 0,
  };
}

const DENIED = /permission|denied|rejected|not allowed/i;

export function parseOpencode(stdout: string): TurnOutput {
  let sessionId: string | null = null;
  const texts: string[] = [];
  const denials: string[] = [];
  const bardo = new BardoCalls();
  let error: string | null = null;
  let finished = false;
  let calledTools = false;
  for (const e of jsonLines(stdout)) {
    if (typeof e.sessionID === "string") sessionId = e.sessionID;
    const part = (e.part ?? {}) as Json;
    if (e.type === "text" && str(part.text).trim()) texts.push(str(part.text));
    else if (e.type === "tool_use") {
      const state = (part.state ?? {}) as Json;
      if (/^bash$/i.test(str(part.tool))) {
        const id = str(part.callID) || str(part.id);
        bardo.start(id, str((state.input as Json | undefined)?.command));
        if (state.status === "completed") bardo.finish(id, str(state.output));
        else if (state.status === "error") bardo.finish(id, str(state.error));
      }
      if (state.status === "error" && DENIED.test(str(state.error)))
        denials.push(
          `${str(part.tool)}: ${JSON.stringify(state.input ?? {}).slice(0, 1000)}`,
        );
    } else if (e.type === "step_finish") {
      finished = true;
      calledTools = part.reason === "tool-calls";
    } else if (e.type === "error") {
      const err = (e.error ?? {}) as Json;
      error =
        str((err.data as Json | undefined)?.message) ||
        str(err.message) ||
        str(err.name) ||
        "error";
    }
  }
  if (!finished) error ??= "no step_finish event";
  return {
    sessionId,
    texts,
    final: texts[texts.length - 1] ?? "",
    denials,
    error,
    bardoOutputs: bardo.outputs,
    streamComplete:
      finished && !calledTools && bardo.resolved && brokenLines(stdout) === 0,
  };
}

export function parseCodex(stdout: string): TurnOutput {
  let sessionId: string | null = null;
  const texts: string[] = [];
  let error: string | null = null;
  let finished = false;
  const bardo = new BardoCalls();
  for (const e of jsonLines(stdout)) {
    if (e.type === "thread.started" && typeof e.thread_id === "string")
      sessionId = e.thread_id;
    else if (e.type === "item.completed") {
      const item = (e.item ?? {}) as Json;
      if (item.type === "agent_message" && str(item.text).trim())
        texts.push(str(item.text));
      else if (item.type === "command_execution") {
        const id = str(item.id);
        bardo.start(id, str(item.command));
        if (typeof item.aggregated_output === "string")
          bardo.finish(id, item.aggregated_output);
      }
    } else if (e.type === "turn.completed") finished = true;
    else if (e.type === "turn.failed" || e.type === "error") {
      const err = (e.error ?? {}) as Json;
      error = str(err.message) || str(e.message) || "error";
    }
  }
  if (!finished) error ??= "no turn.completed event";
  return {
    sessionId,
    texts,
    final: texts[texts.length - 1] ?? "",
    denials: [],
    error,
    bardoOutputs: bardo.outputs,
    streamComplete: finished && bardo.resolved && brokenLines(stdout) === 0,
  };
}
