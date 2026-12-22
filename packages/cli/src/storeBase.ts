import {
  ENTITY_FOLDERS,
  isRecord,
  SESSION_ZERO_PATH,
  type Warning,
} from "@bardo/core";
import type { Effect } from "effect";
import pkg from "../package.json" with { type: "json" };
import { BardoError, bardoError, errnoOf, errorText } from "./errors.ts";

export const isEntityPath = (rel: string) =>
  rel.endsWith(".md") &&
  ENTITY_FOLDERS.some(
    (f) => rel.startsWith(`${f}/`) && !rel.slice(f.length + 1).includes("/"),
  );
/** What wrote an index shard: another Bardo's parser may read a file otherwise. */
export const INDEX_MADE = `bardo ${pkg.version}`;

/** The hint for a folder or a pipe where a file goes. Removing session zero's never finishes it. */
export const nonFileHint = (rel: string) =>
  rel === SESSION_ZERO_PATH
    ? "Replace it with the real session-zero file; Bardo writes it anew with the next bardo setup answer once it is gone. Neither finishes session zero."
    : "Replace it with a real file, or remove it.";
export interface StoreOptions {
  readonly lockWaitMs?: number;
  readonly fault?: (step: string) => Effect.Effect<void, unknown>;
  readonly now?: () => Date;
  readonly warn?: (w: Warning) => void;
  readonly onCommit?: (c: { seq: number; command: string }) => void;
  /** INDEX_SETTLE_MS, shorter for the tests. */
  readonly settleMs?: number;
  /** MAX_LOG_BYTES, lower for the tests. */
  readonly logCapBytes?: number;
}

export const JOURNAL = ".bardo/pending.json";
export const STATE = ".bardo/state.json";
export const EVENTS = ".bardo/events.jsonl";
export const DICE = ".bardo/dice.jsonl";

/** The bytes after a log's last newline: a line a crash cut off while it was written, or none. */
export const tornTail = (bytes: Buffer) =>
  bytes.subarray(bytes.lastIndexOf(0x0a) + 1);
/**
 * Whether `torn` is the start of `line`, cut off by a crash: compared as bytes, since a cut can
 * fall inside a character, which reading the log as text would turn into U+FFFD (#73).
 */
export const cutFrom = (line: string | Buffer, torn: Buffer) => {
  const whole = typeof line === "string" ? Buffer.from(line) : line;
  return (
    torn.length > 0 &&
    torn.length < whole.length &&
    whole.subarray(0, torn.length).equals(torn)
  );
};

export const isTag = (e: unknown, ...tags: string[]) => {
  const reason = isRecord(e) ? e.reason : undefined;
  const tag = isRecord(reason) ? reason._tag : undefined;
  return typeof tag === "string" && tags.includes(tag);
};

export const internal = (e: unknown) =>
  e instanceof BardoError
    ? e
    : bardoError("INTERNAL", `File system error: ${errorText(e)}`);

/**
 * Why a campaign file or folder cannot be read, by the errno its read failed with: its own
 * problem, for the GM to fix. A file under a folder Bardo may not search fails as the file, so its
 * hint names its folders too.
 */
const UNREADABLE: Readonly<
  Record<string, readonly [string, { file: string; folder: string }]>
> = {
  EACCES: [
    "Bardo may not read it (permission denied)",
    {
      file: "Give it read permission, and the folders it is in read and search (execute) permission, for the user who runs Bardo, then run bardo check.",
      folder:
        "Give it read and search (execute) permission for the user who runs Bardo, then run bardo check.",
    },
  ],
  EPERM: [
    "Bardo may not read it (operation not permitted)",
    {
      file: "Give it read permission, and the folders it is in read and search (execute) permission, for the user who runs Bardo, then run bardo check.",
      folder:
        "Give it read and search (execute) permission for the user who runs Bardo, then run bardo check.",
    },
  ],
  ELOOP: [
    "its symbolic links do not end",
    {
      file: "Replace the link with a real file.",
      folder: "Replace the link with a real folder.",
    },
  ],
  ENAMETOOLONG: [
    "the path its link leads to is too long",
    {
      file: "Replace the link with a real file.",
      folder: "Replace the link with a real folder.",
    },
  ],
  EIO: [
    "the disk gave an input/output error",
    {
      file: "Copy it back from a backup or version control, then run bardo check.",
      folder:
        "Copy it back from a backup or version control, then run bardo check.",
    },
  ],
};
/** EPERM is a permission refused, but on Windows also a file another program is deleting. */
const unreadableOn = (code: string, platform: NodeJS.Platform) =>
  code === "EPERM" && platform === "win32" ? undefined : UNREADABLE[code];
export const UNWRITABLE: Readonly<Record<string, string>> = {
  EACCES: "Bardo may not write there (permission denied)",
  EPERM: "Bardo may not write there (operation not permitted)",
  EROFS: "the file system is read-only",
};

/**
 * A file system failure on the campaign file or folder `rel` (a folder ends in /), named by its
 * campaign path, never the absolute one the system error holds (nor a temp file's). A read that
 * fails for the file's own reason (UNREADABLE), or a folder that is a file, is BAD_FILE, as a link
 * out is; a write Bardo may not make stays INTERNAL, as it was, with a hint; any other failure is
 * INTERNAL naming the file. On Windows an EPERM is not taken for a permission: a file another
 * program is deleting gives it too.
 */
export const fileFailure = (
  rel: string,
  access: "read" | "write",
  e: unknown,
  platform: NodeJS.Platform = process.platform,
): BardoError => {
  if (e instanceof BardoError) return e;
  const code = errnoOf(e);
  if (code === undefined) return internal(e);
  const folder = rel.endsWith("/");
  if (access === "read" && folder && code === "ENOTDIR")
    return bardoError(
      "BAD_FILE",
      `${rel} cannot be listed: it, or a folder above it, is a file.`,
      "Move the file away, then run bardo check.",
      rel,
    );
  const unreadable = access === "read" ? unreadableOn(code, platform) : null;
  if (unreadable)
    return bardoError(
      "BAD_FILE",
      `${rel} cannot be read: ${unreadable[0]}.`,
      folder ? unreadable[1].folder : unreadable[1].file,
      rel,
    );
  const unwritable =
    access === "write" && !(code === "EPERM" && platform === "win32")
      ? UNWRITABLE[code]
      : undefined;
  if (unwritable)
    return bardoError(
      "INTERNAL",
      `${rel} cannot be written: ${unwritable}.`,
      `Give ${folder ? "it" : "the folder it is in"} write and search (execute) permission${folder ? "" : ", and the file write permission,"} for the user who runs Bardo, then run bardo check before anything else: it says whether the command stopped part-way, which the next command finishes, or changed nothing.`,
      rel,
    );
  return bardoError(
    "INTERNAL",
    `${rel} could not be ${access === "read" ? "read" : "written"}: file system error ${errorText(e)}.`,
    undefined,
    rel,
  );
};
/** `op` on the campaign file `rel`, a failure named as fileFailure names it. */
export const onFile = <A>(
  rel: string,
  access: "read" | "write",
  op: () => A,
): A => {
  try {
    return op();
  } catch (e) {
    throw fileFailure(rel, access, e);
  }
};
