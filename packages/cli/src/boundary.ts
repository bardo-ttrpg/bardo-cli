import {
  fieldKind,
  type Lens,
  markData,
  redactDeep,
  redactStrings,
  slugify,
  stripControl,
  unreadShown,
  type Warning,
  warningsSeen,
} from "@bardo/core";
import { Effect } from "effect";
import { BardoError, bardoError, errorText } from "./errors.ts";
import { viewLens } from "./lens.ts";
import type { Printable, Success } from "./output.ts";
import { NAMED_FOLDER_TEXTS, type Store } from "./store.ts";
import type { Invocation, Typed } from "./typed.ts";

/** A command that committed: the event it wrote. */
export interface Recorded {
  readonly seq: number;
  readonly command: string;
}

/** Whether the party view applies to this command's output, and what it is built from. */
type Lensing =
  | { readonly kind: "none" }
  | {
      readonly kind: "party";
      readonly store: Store;
      readonly tolerant: boolean;
      readonly invocation: () => Invocation;
    };

/** What one command left behind for the boundary to act on. */
interface Settled {
  readonly notices: readonly Warning[];
  readonly recorded: Recorded | null;
  readonly lensing: Lensing;
  /** The command shows the GM view: only then do the warnings marked for the GM show. */
  readonly gm: boolean;
}

/**
 * What the running command tells the boundary: its store, its notices, the event it committed.
 * One command runs per process, so this is a single instance; commands report through its
 * methods and only `protect` reads it, through `settle`.
 */
class Emission {
  #invocation: () => Invocation = () => ({
    typed: [],
    gmReply: false,
    gm: false,
  });
  #gm = false;
  #tolerant = false;
  #store: Store | null = null;
  #recorded: Recorded | null = null;
  readonly #notices: Warning[] = [];

  /** What was typed on the command line, read only when a party reply's refusal quotes it. */
  invoked(f: () => Invocation) {
    this.#invocation = f;
  }

  begin(opts: { gm?: boolean; tolerant?: boolean }) {
    this.#gm = opts.gm ?? false;
    this.#tolerant = opts.tolerant ?? false;
    this.#store = null;
    this.#recorded = null;
    this.#notices.length = 0;
  }

  opened(store: Store) {
    this.#store = store;
  }

  notice(w: Warning) {
    this.#notices.push(w);
  }

  committed(c: Recorded) {
    this.#recorded = c;
  }

  settle(): Settled {
    const notices = this.#notices.splice(0);
    const lensing: Lensing =
      this.#gm || this.#store === null
        ? { kind: "none" }
        : {
            kind: "party",
            store: this.#store,
            tolerant: this.#tolerant,
            invocation: this.#invocation,
          };
    return { notices, recorded: this.#recorded, lensing, gm: this.#gm };
  }
}

export const emission = new Emission();

export const PATHS_HIDDEN_HINT =
  "run bardo check --gm to see real file paths (GM information: never show it to the player)";
const PATHS_HIDDEN: Warning = {
  code: "PATHS_HIDDEN",
  message: `Some file paths are shown as the party knows them, with a hidden name replaced; to repair files, ${PATHS_HIDDEN_HINT}.`,
};

const hidesPath = (lens: Lens, value: unknown): boolean => {
  if (Array.isArray(value)) return value.some((x) => hidesPath(lens, x));
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(([k, v]) =>
    k === "path" && typeof v === "string"
      ? lens.redact(v, {
          bookkeeping: fieldKind("path", v) === "bookkeeping",
        }) !== v
      : hidesPath(lens, v),
  );
};

export const UNVIEWABLE =
  "The party view could not be built, so Bardo shows no details. Run bardo check, fix what it reports, then run the command again.";

/**
 * The hint an error keeps when the party view cannot be built: for an error about this Bardo,
 * not the campaign's files, UNVIEWABLE's "fix what check reports" would contradict it (review
 * m7 P3-14). Fixed text only, never the campaign's.
 */
const UNVIEWABLE_HINTS: Readonly<Record<string, string>> = {
  // check cannot run while another command holds the lock either
  LOCK_TIMEOUT:
    "Try again. Bardo never takes the lock from a running command; if none is running, remove .bardo/lock by hand.",
  CAMPAIGN_TOO_NEW:
    "Update Bardo (pnpm add -g @bardo-ttrpg/cli), then run the command again; bardo check names the campaign's format.",
};

const redactWarnings = (lens: Lens, ws: readonly Warning[]): Warning[] =>
  ws.map((w) => ({
    ...w,
    message: lens.redact(w.message),
    ...(w.path === undefined
      ? {}
      : {
          path: lens.redact(w.path, {
            bookkeeping: fieldKind("path", w.path) === "bookkeeping",
          }),
        }),
  }));

/**
 * A store refusal about a file the party view may not name (a table, a story file, an entity's or
 * a knowledge file it could not read: unreadShown), as the party's check names it: by its kind,
 * with the hint when that does not name the file either. Whether such a file is GM-only, and the
 * name it hides, may be written in it alone, so the lens cannot hide what it cannot read.
 */
const unreadRefusal = (e: BardoError): BardoError => {
  const shown = e.path === undefined ? null : unreadShown(e.path, e.message);
  if (e.path === undefined || shown === null) return e;
  const stem = e.path.slice(e.path.lastIndexOf("/") + 1, -".md".length);
  return bardoError(
    e.code,
    shown.message,
    e.hint?.toLowerCase().includes(stem.toLowerCase()) ? null : e.hint,
  );
};

/** A value a refusal quotes: “…” around what was typed, by the convention of every refusal. */
const QUOTED = /“([^“”]*)”/g;
const fold = (s: string) => s.normalize("NFC").trim().toLowerCase();

/**
 * The arguments a quoted value was typed for: all of one, or a part of one (`<entity>:<key>`,
 * `key=value`, a list), as typed or as its id. A run of words quoted from a typed text (a recap's
 * RECAP_LEAK) is no argument's value: it is the GM's, and its refusal says so.
 */
const typedFor = (quoted: string, typed: readonly Typed[]): string[] => {
  const q = fold(quoted);
  const labels = typed
    .filter(({ value }) =>
      [value, ...value.split(/[:=,]/)].some(
        (part) => q !== "" && (fold(part) === q || slugify(part) === q),
      ),
    )
    .map((t) => t.label);
  return [...new Set(labels)];
};

/**
 * Where `word` stands bare as an argument of a command a refusal suggests (`--reveal debt`,
 * `bardo counter wren debt =<value>`) or as a file's name (`tables/debt.md`). Elsewhere it is the
 * refusal's own word ("a progress clock").
 */
const bare = (word: string) =>
  new RegExp(
    `(?<=(?:--[a-z][a-z-]*|\\bbardo(?: [\\w-]+)*) |\\b[a-z]+/)${word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}(?![\\p{L}\\p{N}_”-])`,
    "gu",
  );

/**
 * A refusal in a party reply never quotes what was typed (issue #68): the party's lens would hide a
 * hidden name or a secret value it quoted, and so tell a guess that hit from one that missed. Each
 * value typed for an argument reads `“…”` with that argument, the same value standing bare
 * as an argument of a command the refusal suggests reads `…`, and the hint ends by pointing to
 * the GM's reply where the command has one. A command typed with --gm or --gm-reply replies as on main.
 */
export const typedRefusal = (
  e: BardoError,
  invocation: () => Invocation,
): BardoError => {
  if (!e.message.includes("“") && !e.hint?.includes("“")) return e;
  const { typed, gmReply, gm } = invocation();
  if (gm) return e;
  const said = new Set<string>();
  for (const text of [e.message, e.hint ?? ""])
    for (const [, quoted = ""] of text.matchAll(QUOTED))
      if (quoted.trim() !== "" && typedFor(quoted, typed).length > 0)
        said.add(quoted);
  if (said.size === 0) return e;
  const unquote = (text: string) =>
    [...said]
      .reduce((t, word) => t.replace(bare(word), "…"), text)
      .replace(QUOTED, (span, quoted: string) =>
        said.has(quoted)
          ? `“…” (${typedFor(quoted, typed).join(" or ")})`
          : span,
      );
  const hint = [
    e.hint === null ? "" : unquote(e.hint),
    gmReply ? GM_REPLY_WHOLE : "",
  ]
    .filter(Boolean)
    .join(" ");
  return bardoError(e.code, unquote(e.message), hint === "" ? null : hint);
};

export const GM_REPLY_WHOLE = "--gm-reply gives the whole reply.";

/** A command's result: `Success` as it comes out of the command, `Printable` once the text is final. */
export type Outcome<S = Success> =
  | { readonly ok: true; readonly success: S }
  | { readonly ok: false; readonly error: BardoError };

export type Printed = Outcome<Printable>;

const printed = (success: Printable): Printed => ({ ok: true, success });
const failed = (error: BardoError): Printed => ({ ok: false, error });

const recordedSuccess = (c: Recorded, code: string): Printable => ({
  command: c.command,
  revision: c.seq,
  data: null,
  warnings: [
    {
      code: "OUTPUT_FAILED",
      message: `The change was recorded as event ${c.seq}, but its output could not be shown (${code}). Do not run the command again: bardo history shows what happened.`,
    },
  ],
  text: `Recorded (event ${c.seq}).`,
});

const sanitize = (value: unknown, key: (k: string) => string): unknown => {
  if (typeof value === "string") return stripControl(value);
  if (Array.isArray(value)) return value.map((x) => sanitize(x, key));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => {
      const s = stripControl(k);
      return [s === k ? k : key(s), sanitize(v, key)];
    }),
  );
};
/** An error's words as `shown` makes them: sanitised, or seen through a lens. */
const errorShown = (
  e: NonNullable<Success["error"]>,
  shown: (text: string) => string,
) => ({
  code: e.code,
  message: shown(e.message),
  hint: e.hint === null ? null : shown(e.hint),
});
const sanitizeOutcome = (o: Outcome, key: (k: string) => string): Outcome => {
  const s = (t: string) => stripControl(t);
  if (o.ok) {
    const success = o.success;
    const common = {
      data: sanitize(success.data, key),
      warnings: success.warnings.map((w) => ({
        ...w,
        message: s(w.message),
        ...(w.path === undefined ? {} : { path: s(w.path) }),
      })),
      ...(success.error === undefined
        ? {}
        : { error: errorShown(success.error, s) }),
    };
    return {
      ok: true,
      success:
        success.render === undefined
          ? { ...success, ...common, text: s(success.text) }
          : { ...success, ...common },
    };
  }
  return { ok: false, error: new BardoError(errorShown(o.error, s)) };
};

/** Bytes around the parts of a rendered text that came from data. Control characters, so no sanitised data holds them. */
export const DATA_OPEN = "\u0002";
export const DATA_CLOSE = "\u0003";

export function dataRanges(
  marked: string,
  plain: string,
): (readonly [number, number])[] | null {
  const ranges: [number, number][] = [];
  let out = "";
  let start = -1;
  for (const c of marked) {
    if (c === DATA_OPEN) {
      if (start >= 0) return null;
      start = out.length;
    } else if (c === DATA_CLOSE) {
      if (start < 0) return null;
      if (out.length > start) ranges.push([start, out.length]);
      start = -1;
    } else out += c;
  }
  return start < 0 && out === plain ? ranges : null;
}

export function lastNet(
  lens: Lens,
  plain: string,
  marked: string | null,
): string {
  const text = stripControl(plain);
  const ranges =
    marked === null || text !== plain || text.normalize("NFC") !== text
      ? null
      : dataRanges(marked, plain);
  const exempt =
    ranges !== null &&
    !lens
      .fixedWordHits(text)
      .some(([s, e]) => ranges.some(([a, b]) => s < b && a < e));
  return lens.redact(text, {
    bookkeeping: true,
    ...(exempt ? { fixedWords: true } : {}),
  });
}

const rendered = (
  o: Outcome,
  view: (data: unknown) => unknown,
  recorded: Recorded | null,
  mark = false,
): { outcome: Printed; fromData: boolean; marked: string | null } => {
  if (!o.ok) return { outcome: o, fromData: false, marked: null };
  const success = o.success;
  if (success.render === undefined)
    return { outcome: printed(success), fromData: false, marked: null };
  const { render, ...s } = success;
  try {
    const data = view(s.data);
    const text = render(data);
    let marked: string | null = null;
    if (mark)
      try {
        marked = render(markData(data, DATA_OPEN, DATA_CLOSE));
      } catch {
        marked = null;
      }
    return {
      outcome: printed({ ...s, text }),
      fromData: true,
      marked,
    };
  } catch (d) {
    if (recorded !== null)
      return {
        outcome: printed(recordedSuccess(recorded, "INTERNAL")),
        fromData: false,
        marked: null,
      };
    return {
      outcome: failed(
        bardoError("INTERNAL", `Unexpected error: ${errorText(d)}`),
      ),
      fromData: false,
      marked: null,
    };
  }
};

export const protect = (outcome: Outcome) =>
  Effect.gen(function* () {
    const { notices, recorded, lensing, gm } = emission.settle();
    let o: Outcome = outcome;
    // Found before any campaign is read, so no lens exists to redact the path the GM typed with.
    if (
      !o.ok &&
      o.error.code === "NO_CAMPAIGN" &&
      !(
        NAMED_FOLDER_TEXTS.has(o.error.message) &&
        (o.error.hint === null || NAMED_FOLDER_TEXTS.has(o.error.hint))
      )
    )
      o = { ok: false, error: bardoError("NO_CAMPAIGN") };
    if (!o.ok && recorded !== null)
      o = { ok: true, success: recordedSuccess(recorded, o.error.code) };
    if (o.ok)
      o = {
        ok: true,
        success: {
          ...o.success,
          warnings: warningsSeen([...o.success.warnings, ...notices], gm),
        },
      };
    if (lensing.kind === "none")
      return rendered(
        sanitizeOutcome(o, (k) => k),
        (d) => d,
        recorded,
      ).outcome;
    const built = yield* Effect.result(
      viewLens(
        lensing.store,
        { kind: "party" },
        lensing.tolerant ? "tolerant" : "fail-closed",
      ),
    );
    const lens = built._tag === "Success" ? built.success.lens : null;
    if (lens === null) {
      if (!o.ok)
        return failed(
          bardoError(
            o.error.code,
            undefined,
            UNVIEWABLE_HINTS[o.error.code] ?? UNVIEWABLE,
          ),
        );
      if (recorded !== null)
        return printed({
          command: o.success.command,
          revision: o.success.revision,
          data: null,
          warnings: [
            {
              code: "VIEW_UNAVAILABLE",
              message:
                "The command was recorded, but the party view could not be built afterwards, so its output is withheld. Run bardo check.",
            },
          ],
          text: `Done (event ${o.success.revision}).`,
        });
      return failed(bardoError("BAD_FILE", undefined, UNVIEWABLE));
    }
    if (!o.ok)
      o = {
        ok: false,
        error: typedRefusal(unreadRefusal(o.error), lensing.invocation),
      };
    const r = rendered(
      sanitizeOutcome(o, (k) => lens.redact(k)),
      (d) => redactStrings(lens, d),
      recorded,
      true,
    );
    const p = r.outcome;
    if (!p.ok)
      return failed(new BardoError(errorShown(p.error, (t) => lens.redact(t))));
    const s = p.success;
    const pathsHidden = hidesPath(lens, s.data) || hidesPath(lens, s.warnings);
    return printed({
      ...s,
      ...(s.error === undefined
        ? {}
        : { error: errorShown(s.error, (t) => lens.redact(t)) }),
      data: redactDeep(lens, s.data),
      warnings: [
        ...redactWarnings(lens, s.warnings),
        ...(pathsHidden ? [PATHS_HIDDEN] : []),
      ],
      text: r.fromData ? lastNet(lens, s.text, r.marked) : lens.redact(s.text),
    });
  });
