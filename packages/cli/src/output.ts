import { createInterface } from "node:readline";
import {
  type ErrorCode,
  exitCodeFor,
  stripControl,
  type Warning,
} from "@bardo/core";
import type { BardoError } from "./errors.ts";

export const clean = stripControl;

interface Reported {
  readonly command: string;
  readonly revision: number;
  readonly data: unknown;
  readonly warnings: readonly Warning[];
  /**
   * A report that still fails (check finding errors, or a stopped command): printed whole, with
   * `ok: false`, this error and its exit code.
   */
  readonly error?: {
    readonly code: ErrorCode;
    readonly message: string;
    readonly hint: string | null;
  };
}

/** What a command hands the boundary: its text now, or a renderer to run on the redacted data. */
export type Success = Reported &
  (
    | { readonly text: string; readonly render?: never }
    | { readonly render: (data: unknown) => string; readonly text?: never }
  );

/** A success after the boundary: the text is final, whichever way it was made. */
export type Printable = Reported & { readonly text: string };

/**
 * A renderer for `data` that the boundary can call with the redacted copy of it.
 * Redaction and sanitising rewrite strings and unsafe keys, never the shape, so the copy
 * is a `D` again; this is the one place that says so.
 */
export const erased = <D>(
  data: D,
  render: (data: D) => string,
): { readonly data: unknown; readonly render: (data: unknown) => string } => ({
  data,
  render: (copy) => render(copy as D),
});

const writeOut = (s: string) => {
  process.stdout.write(s.endsWith("\n") ? s : `${s}\n`);
};
const writeErr = (s: string) => {
  process.stderr.write(s.endsWith("\n") ? s : `${s}\n`);
};

/** `bardo play`: the agent's reply once it has been checked, and the notices around it. */
export const emitPlay = writeOut;
export const emitPlayNotice = writeErr;
export const emitPrompt = (s: string) => {
  process.stdout.write(s);
};

const errorLine = (e: NonNullable<Reported["error"]>) =>
  clean(`error ${e.code}: ${e.message}${e.hint ? `\nhint: ${e.hint}` : ""}`);

export function emitSuccess(s: Printable, json: boolean) {
  if (s.error !== undefined) process.exitCode = exitCodeFor(s.error.code);
  if (json) {
    writeOut(
      JSON.stringify({
        ok: s.error === undefined,
        command: s.command,
        revision: s.revision,
        data: s.data,
        warnings: s.warnings,
        ...(s.error === undefined ? {} : { error: s.error }),
      }),
    );
    return;
  }
  const lines = [
    s.text,
    ...s.warnings.map(
      (w) => `warning ${w.code}: ${w.message}${w.path ? ` (${w.path})` : ""}`,
    ),
  ];
  writeOut(clean(lines.filter((l) => l !== "").join("\n")));
  if (s.error !== undefined) writeErr(errorLine(s.error));
}

export function emitFailure(e: BardoError, json: boolean) {
  process.exitCode = exitCodeFor(e.code);
  if (json) {
    writeOut(
      JSON.stringify({
        ok: false,
        error: { code: e.code, message: e.message, hint: e.hint },
      }),
    );
    return;
  }
  writeErr(errorLine(e));
}

/** True when a person is at a terminal: both stdin and stdout are TTYs. */
export const atTerminal = () =>
  process.stdin.isTTY === true && process.stdout.isTTY === true;

/**
 * Asks one question at the terminal and gives the typed line, or null when the person ends the
 * input (Ctrl-D). Ctrl-C ends the process as an interrupt, as it does in every other command. The question holds no campaign text.
 */
export const askLine = (question: string): Promise<string | null> =>
  new Promise((resolve) => {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    let answered = false;
    rl.on("close", () => {
      if (!answered) {
        process.stdout.write("\n");
        resolve(null);
      }
    });
    rl.on("SIGINT", () => {
      rl.close();
      process.kill(process.pid, "SIGINT");
    });
    rl.question(question, (line) => {
      answered = true;
      rl.close();
      resolve(line);
    });
  });
