import {
  ERROR_CODES,
  type ErrorCode,
  isRecord,
  type Refusal,
} from "@bardo/core";
import { Data } from "effect";

/** The `message` of a thrown value when it has one, else the value itself. */
const messageOf = (e: unknown): unknown => (isRecord(e) ? (e.message ?? e) : e);

/**
 * The errno code of a file system failure: Node's own error, or the one an Effect PlatformError
 * wraps (its reason's cause).
 */
export const errnoOf = (e: unknown): string | undefined => {
  if (!isRecord(e)) return undefined;
  if (typeof e.code === "string" && typeof e.syscall === "string")
    return e.code;
  return isRecord(e.reason) ? errnoOf(e.reason.cause) : undefined;
};

/**
 * What a thrown value says, for a reply: a file system failure by its errno code (or Effect's
 * tag) and the call that failed, never its message, which holds an absolute path of the machine
 * (Node's `EACCES: permission denied, open '/…'`, a PlatformError's `(/…)`).
 */
export const errorText = (e: unknown): string => {
  if (!isRecord(e)) return String(e);
  if (typeof e.code === "string" && typeof e.syscall === "string")
    return `${e.code} (${e.syscall})`;
  const r = e.reason;
  if (isRecord(r) && typeof r._tag === "string")
    return `${errnoOf(r.cause) ?? r._tag} (${String(r.module)}.${String(r.method)})`;
  return String(messageOf(e));
};

export class BardoError extends Data.TaggedError("BardoError")<{
  readonly code: ErrorCode;
  readonly message: string;
  readonly hint: string | null;
  /** The campaign file the refusal is about, when the store names one (boundary.ts reads it). */
  readonly path?: string;
}> {}

export const bardoError = (
  code: ErrorCode,
  message?: string,
  hint?: string | null,
  path?: string,
) =>
  new BardoError({
    code,
    message: message ?? ERROR_CODES[code][1],
    hint: hint ?? null,
    ...(path === undefined ? {} : { path }),
  });

export const fromRefusal = (r: Refusal) =>
  new BardoError({ code: r.code, message: r.message, hint: r.hint });
