import { headerText, utf8Length } from "../text.ts";
import { normalProtected, type Protected } from "./lens.ts";

const MAX_SCAN = 64 * 1024;
const BARE_ID = /^[a-z][a-z0-9_.-]{0,79}$/;

const KEYS: ReadonlySet<string> = new Set([
  "bardo",
  "id",
  "name",
  "shown_as",
  "aliases",
  "at",
  "exits",
  "routine",
  "profile",
  "quantity",
  "capacity",
  "equipped",
  "pinned",
  "hidden",
  "conditions",
  "facts",
  "counters",
  "managed",
  "secret",
]);

const isBlank = (c: string) => c === " " || c === "\t";
const isKeyChar = (c: string) =>
  (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";

/**
 * The text of a value as written: a quoted string's content, however broken, or the bare text. A
 * double-quoted value is read as JSON where it parses; a single-quoted one as YAML writes it, with
 * `''` for a quote.
 */
const looseText = (raw: string): string => {
  const text = raw.trim();
  if (text.startsWith("'")) {
    const inner = text.slice(1);
    return (inner.endsWith("'") ? inner.slice(0, -1) : inner).replaceAll(
      "''",
      "'",
    );
  }
  if (!text.startsWith('"')) return text;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === "string") return value;
  } catch {}
  const inner = text.slice(1);
  return inner.endsWith('"') ? inner.slice(0, -1) : inner;
};

const looseList = (raw: string): string[] => {
  try {
    const value: unknown = JSON.parse(raw);
    if (Array.isArray(value))
      return value.filter((v): v is string => typeof v === "string");
  } catch {}
  return [...raw.matchAll(/"([^"]*)"|'([^']*)'/g)].map(
    (m) => m[1] ?? m[2] ?? "",
  );
};

/** `key: value` or `key : value`, as one pass over the line; null when the line is not one. */
const keyed = (line: string): { key: string; value: string } | null => {
  let end = 0;
  while (end < line.length && isKeyChar(line.charAt(end))) end++;
  if (end === 0) return null;
  let colon = end;
  while (colon < line.length && isBlank(line.charAt(colon))) colon++;
  return line.charAt(colon) === ":"
    ? { key: line.slice(0, end), value: line.slice(colon + 1) }
    : null;
};

/**
 * What an entity file that does not parse still says to hide: its names and aliases while it has a
 * shown_as, and the values of its secret block. The header is read line by line and forgiving, so
 * an error in an unrelated field cannot make the file forget what it hides; a party view then
 * redacts the file's name, in its path too. It reads the header however a
 * person may have written it by hand: after blank lines, with blanks around a fence, CR-only line
 * ends, indented as a whole, `key :`, single-quoted . Null when the file
 * hides nothing or is not an entity file.
 */
export function recoverProtected(text: string): Protected | null {
  const lines = text.slice(0, MAX_SCAN).replace(/\r\n?/g, "\n").split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  if (first < 0 || (lines[first] ?? "").trim() !== "---") return null;
  const names: string[] = [];
  const aliases: string[] = [];
  const secrets: string[] = [];
  let shownAs: string | undefined;
  let id = "unreadable";
  let inSecret = false;
  let bareSecret = false;
  let base = -1;
  // the key with no value on its line, whose `- item` lines follow
  let listed: string[] | null = null;
  for (const line of lines.slice(first + 1)) {
    const rest = line.trimStart();
    if (rest.trimEnd() === "---") break;
    if (rest === "" || (rest.startsWith("#") && inSecret)) continue;
    if (listed && rest.startsWith("- ")) {
      listed.push(looseText(rest.slice(2)));
      continue;
    }
    const indent = line.length - rest.length;
    if (base < 0) base = indent;
    if (indent > base) {
      bareSecret = false;
      const colon = rest.indexOf(":");
      if (inSecret && rest.startsWith("- "))
        secrets.push(looseText(rest.slice(2)));
      else if (inSecret && colon > 0)
        secrets.push(looseText(rest.slice(colon + 1)));
      continue;
    }
    inSecret = false;
    listed = null;
    const field = keyed(rest);
    const afterSecret = bareSecret;
    bareSecret = false;
    if (field === null) continue;
    if (afterSecret && !KEYS.has(field.key)) {
      secrets.push(looseText(field.value));
      inSecret = field.value.trim() === "";
    }
    switch (field.key) {
      case "secret":
        if (field.value.trim() !== "") secrets.push(looseText(field.value));
        inSecret = field.value.trim() === "";
        bareSecret = inSecret;
        break;
      case "name":
        if (field.value.trim() === "") listed = names;
        else names.push(looseText(field.value));
        break;
      case "shown_as":
        if (shownAs === undefined && looseText(field.value) !== "")
          shownAs = looseText(field.value);
        break;
      case "aliases":
        if (field.value.trim() === "") listed = aliases;
        else aliases.push(...looseList(field.value));
        break;
      case "id":
        if (BARE_ID.test(looseText(field.value))) id = looseText(field.value);
        break;
    }
  }
  return normalProtected({
    id,
    names: shownAs === undefined ? [] : [...names, ...aliases],
    ...(shownAs === undefined ? {} : { shownAs }),
    secrets,
  });
}

const MAX_FILE_BYTES = 64 * 1024;

/** A value as the header format writes one: a number, true, false or a JSON string. */
const exactScalar = (raw: string): string | null => {
  const text = raw.trim();
  if (text === "true" || text === "false" || /^-?\d+(\.\d+)?$/.test(text))
    return text;
  if (!text.startsWith('"')) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
};

/**
 * What a file that cannot be read still hides, only when that is certain: every name, shown_as
 * and secret the header holds was read as written. `protection` is null when the file hides
 * nothing; the whole result is null when any of them is in a line that does not read (a broken
 * secret line, a shown_as that is no quoted text, names beside a shown_as that do not read, an
 * unknown unindented line, a header that does not close), so the caller must refuse the file.
 */
export function skippedProtection(
  text: string,
): { readonly protection: Protected | null } | null {
  if (utf8Length(text) > MAX_FILE_BYTES) return null;
  const normalized = headerText(text);
  if (!normalized.startsWith("---\n")) return null;
  const end = normalized.indexOf("\n---\n", 3);
  const closed =
    end >= 0 ? end : normalized.endsWith("\n---") ? normalized.length - 4 : -1;
  if (closed < 0) return null;
  const headLines = normalized.slice(4, closed + 1).split("\n");
  const names: string[] = [];
  const secrets: string[] = [];
  const shown: string[] = [];
  let shownBroken = false;
  let namesBroken = false;
  let id = "unreadable";
  let inSecret = false;
  let bareSecret = false;
  for (const raw of headLines) {
    if (raw.trim() === "" || raw.trimStart().startsWith("#")) continue;
    const top = /^([A-Za-z_][A-Za-z0-9_-]*):(?: (.*))?$/.exec(raw);
    if (top === null) {
      if (/^\s/.test(raw)) {
        bareSecret = false;
        if (!inSecret) {
          // an indented line that hides something: not read as certain
          if (/^\s+(name|shown_as|aliases|secret)\s*:/.test(raw)) return null;
          continue;
        }
        const m = /^ {2}([^:\s][^:]*): ?(.*)$/.exec(raw);
        const value = m === null ? null : exactScalar(m[2] ?? "");
        if (value === null) return null;
        secrets.push(value);
        continue;
      }
      return null;
    }
    inSecret = false;
    const key = top[1] ?? "";
    const value = (top[2] ?? "").trim();
    if (bareSecret && !KEYS.has(key)) return null;
    bareSecret = false;
    switch (key) {
      case "secret":
        if (value !== "") return null;
        inSecret = true;
        bareSecret = true;
        break;
      case "name": {
        const v = exactScalar(value);
        if (v === null || !value.startsWith('"')) namesBroken = true;
        else names.push(v);
        break;
      }
      case "shown_as": {
        const v = value.startsWith('"') ? exactScalar(value) : null;
        if (v === null) shownBroken = true;
        else shown.push(v);
        break;
      }
      case "aliases": {
        let list: unknown;
        try {
          list = JSON.parse(value);
        } catch {
          list = null;
        }
        if (Array.isArray(list) && list.every((a) => typeof a === "string"))
          names.push(...(list as string[]));
        else namesBroken = true;
        break;
      }
      case "id":
        if (BARE_ID.test(value)) id = value;
        break;
    }
  }
  if (shownBroken || new Set(shown).size > 1) return null;
  const shownAs = shown[0];
  if (shownAs !== undefined && namesBroken) return null;
  return {
    protection: normalProtected({
      id,
      names: shownAs === undefined ? [] : names,
      ...(shownAs === undefined ? {} : { shownAs }),
      secrets,
    }),
  };
}

/**
 * The id a file's header states, when that is certain: one unindented `id:` line in a header that
 * opens the file, holding a bare id or one in plain quotes. Null for any other file.
 */
export function strictHeaderId(text: string): string | null {
  const normalized = headerText(text);
  if (!normalized.startsWith("---\n")) return null;
  const lines: string[] = [];
  for (const raw of normalized.slice(4).split("\n")) {
    if (raw === "---") break;
    if (raw.startsWith("id:")) lines.push(raw);
  }
  const [line] = lines;
  if (lines.length !== 1 || line === undefined) return null;
  const m = /^id:(?: +(.*?))? *$/.exec(line);
  if (m === null) return null;
  const value = m[1] ?? "";
  const quoted = /^(["'])(.*)\1$/.exec(value);
  const bare = quoted === null ? value : (quoted[2] ?? "");
  return BARE_ID.test(bare) ? bare : null;
}
