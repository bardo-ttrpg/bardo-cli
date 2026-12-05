import {
  ERROR_CODES,
  type ErrorCode,
  isRecord,
  type Refusal,
} from "@bardo/core";
import { Data } from "effect";

/** The `message` of a thrown value when it has one, else the value itself. */
export const messageOf = (e: unknown): unknown =>
  isRecord(e) ? (e.message ?? e) : e;

export class BardoError extends Data.TaggedError("BardoError")<{
  readonly code: ErrorCode;
  readonly message: string;
  readonly hint: string | null;
}> {}

export const bardoError = (
  code: ErrorCode,
  message?: string,
  hint?: string | null,
) =>
  new BardoError({
    code,
    message: message ?? ERROR_CODES[code][1],
    hint: hint ?? null,
  });

export const fromRefusal = (r: Refusal) =>
  new BardoError({ code: r.code, message: r.message, hint: r.hint });
