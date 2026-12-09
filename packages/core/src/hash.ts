import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

/** Lowercase hex SHA-256 digest (64 characters). Only `sha256Hex` and `isSha256` make one. */
export type Sha256 = string & { readonly __brand: "Sha256" };

const SHA256 = /^[0-9a-f]{64}$/;

export const isSha256 = (x: unknown): x is Sha256 =>
  typeof x === "string" && SHA256.test(x);

/** Lowercase hex SHA-256 of the UTF-8 bytes of `text`. */
export const sha256Hex = (text: string | Uint8Array): Sha256 =>
  bytesToHex(
    sha256(typeof text === "string" ? utf8ToBytes(text) : text),
  ) as Sha256;

/** Lowercase hex HMAC-SHA-256 of `text` under `key` (both UTF-8). */
export const hmacSha256Hex = (key: string, text: string): string =>
  bytesToHex(hmac(sha256, utf8ToBytes(key), utf8ToBytes(text)));

/**
 * The tail of an id Bardo makes for what an event makes (`th`, `cl`, `q`, `<stem>-e`): twelve hex
 * digits of an HMAC of the event's number under the campaign's secret, so the id carries no event
 * number and no one without the secret can compute it. A function of the event alone, never of
 * what exists (review m13 P2-2).
 */
export const madeHash = (
  salt: string,
  kind: string,
  seq: number,
  base = "",
): string =>
  hmacSha256Hex(salt, JSON.stringify([kind, base, seq])).slice(0, 12);

/**
 * What an id's tail may be when read: the event number older campaigns hold (`th5`, `torch-e12`)
 * or the twelve hex digits made now (`madeHash`). Both stay valid for ever.
 */
export const MADE_TAIL = "(?:\\d{1,15}|[0-9a-f]{12})";
