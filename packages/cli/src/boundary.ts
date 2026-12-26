import {
  type Claim,
  fieldKind,
  type Lens,
  markData,
  printedNumber,
  printedRoll,
  redactDeep,
  redactStrings,
  sightLogOf,
  slugify,
  slugifyUnspelled,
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
import type { Invocation } from "./typed.ts";

/** A command that committed: the event it wrote. */
interface Recorded {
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
    commands: new Set(),
    command: "",
  });
  #gm = false;
  #tolerant = false;
  #pastBroken = false;
  #store: Store | null = null;
  #recorded: Recorded | null = null;
  readonly #notices: Warning[] = [];

  /** What was typed on the command line, read only when a party reply's refusal quotes it. */
  invoked(f: () => Invocation) {
    this.#invocation = f;
  }

  /** The command typed after `bardo`, without its arguments. */
  get command(): string {
    return this.#invocation().command;
  }

  begin(opts: { gm?: boolean; tolerant?: boolean; pastBroken?: boolean }) {
    this.#gm = opts.gm ?? false;
    this.#tolerant = opts.tolerant ?? false;
    this.#pastBroken = opts.pastBroken ?? false;
    this.#store = null;
    this.#recorded = null;
    this.#notices.length = 0;
  }

  /** Which unreadable entity files this command reads past: the GM's own view names them. */
  get pastUnreadable(): "hidden" | "all" | "none" {
    if (this.#gm) return this.#pastBroken ? "all" : "none";
    return this.#tolerant ? "none" : "hidden";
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
 * The hint an error keeps when the party view cannot be built: for an error about this Bardo, not
 * the campaign's files, UNVIEWABLE's "fix what check reports" would contradict it. Fixed text only,
 * never the campaign's.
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

/**
 * A span a refusal quotes: “…” around what was typed, by the convention of every refusal. It runs
 * to the first closing mark, so an opening mark a value held stays inside the span.
 */
const QUOTED = /“([^”]*)”/g;
/** A word, as a refusal and the lens see one: a run of letters and digits. */
const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const words = (s: string) => s.normalize("NFC").match(WORD) ?? [];
/** A word as it compares: case aside, and as an id would write it. */
const keys = (w: string) => [
  w.toLowerCase(),
  slugify(w) ?? "",
  slugifyUnspelled(w) ?? "",
];
const escaped = (s: string) => s.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
/** Text standing apart from the words around it (a value is never a piece of a longer word). */
const apart = (s: string) =>
  `${/^[\p{L}\p{M}\p{N}]/u.test(s) ? "(?<![\\p{L}\\p{M}\\p{N}])" : ""}${escaped(s)}${/[\p{L}\p{M}\p{N}]$/u.test(s) ? "(?![\\p{L}\\p{M}\\p{N}])" : ""}`;
const NUMBER = /^\p{N}+$/u;
/** A value that is one word, such as an id: it may stand bare in a suggested command. */
const ONE_WORD = /^[\p{L}\p{M}\p{N}_-]+$/u;
/**
 * Marks where a whole typed value stood, until the quotes around it are read, and where a quote
 * was replaced, until the marks left outside quotes are: each holds its index as one character of
 * the private use area, which is no letter, digit or quote mark.
 */
const mark = (kind: "value" | "quote", i: number) =>
  `${kind === "value" ? "\uE000" : "\uE002"}${String.fromCharCode(0xe100 + i)}`;
const VALUE = /\uE000([\uE100-\uF8FF])/;
const VALUES = /\uE000([\uE100-\uF8FF])/g;
const QUOTES = /\uE002([\uE100-\uF8FF])/g;
const index = (c: string) => c.charCodeAt(0) - 0xe100;
/** A run of text with a quote mark no quote closed or opened (a value that held one). */
const STRAY = /\S*[“”]\S*/gu;

/**
 * Where a one-word `value` stands bare as an argument of a command a refusal suggests (`--reveal
 * debt`, `bardo counter wren debt =<value>`) or as the name of a file that may be missing
 * (`tables/debt.md`, `rules/debt.md`). A file named for an entity is no such file: a typed id that
 * names nothing gets another refusal (unknown id), so its name hides nothing and the GM needs it
 * to repair the file (`npcs/Hollis.md would not read back`). Elsewhere a word is the refusal's
 * own ("a progress clock"), and so is a name of one of the CLI's commands.
 */
const bare = (value: string) =>
  new RegExp(
    `(?<=(?:--[a-z][a-z-]*|\\bbardo(?: [\\w…-]+)*) |\\b(?:tables|rules)/)${escaped(value)}(?![\\p{L}\\p{N}_”-])`,
    "giu",
  );

/**
 * A refusal in a party reply never repeats what was typed (issue #68): the party's lens would hide
 * a hidden name or a secret value it repeated, and so tell a guess that hit from one that missed.
 * In its message and hint:
 * 1. each value typed that is more than one word, and each such part of one, reads `…`, wherever
 *    it stands and in any case, so a quote mark inside it cannot split a quote;
 * 2. a quote that shares a word of two letters or digits at least with anything typed (case
 *    aside, or as its id) reads `“…”` with
 *    the argument the word was typed for (the first, if several);
 * 3. a quote the lens would change reads `“…”`, so nothing it hides stands beside a typed word;
 *    and a run of text with a quote mark left unpaired by a value that held one reads `…` when
 *    it shares a word with anything typed;
 * 4. a one-word value, or a one-word piece of one, standing bare as an argument of a command the
 *    refusal suggests or as the name of a table or rules file reads `…`, unless it is the name of one of the CLI's commands.
 * A number typed stands (the lens never hides one). RECAP_LEAK, which quotes the GM's words that
 * counted so they can be rewritten, keeps the quotes the lens would not change. Where the
 * command's --gm-reply gives the GM's whole refusal, the hint ends by pointing to it.
 * The rule holds wherever the reply is the party's, whatever flags were typed.
 */
export const typedRefusal = (
  e: BardoError,
  invocation: () => Invocation,
  masks: (text: string) => boolean,
): BardoError => {
  const { typed: all, gmReply, commands } = invocation();
  const typed = all.filter(({ value }) => words(value).length > 0);
  if (typed.length === 0) return e;
  // a number is never hidden (the lens never searches for one), so a number typed may stand;
  // nor is a word of one character, so such a word does not make a quote share it
  const labelOf = new Map<string, string>();
  for (const { label, value } of typed)
    for (const w of words(value).filter(
      (w) => !NUMBER.test(w) && [...w].length >= 2,
    ))
      for (const k of keys(w))
        if (k !== "" && !labelOf.has(k)) labelOf.set(k, label);
  const shared = (span: string) =>
    words(span)
      .flatMap(keys)
      .map((k) => labelOf.get(k))
      .find((l) => l !== undefined);
  // a value, and each part a command splits it into (`<entity>:<key>`, `key=value`, a list)
  const whole = typed
    .flatMap(({ value }, i) =>
      [value, ...value.split(/[:=,]/)].map((v) => ({ value: v.trim(), i })),
    )
    .filter(({ value }) => words(value).length > 0 && !ONE_WORD.test(value))
    .sort((x, y) => y.value.length - x.value.length);
  // the pieces of every value (`carries` of `carries=1`) that a suggested command may repeat
  const single = typed
    .flatMap((t) => t.value.normalize("NFC").split(/[^\p{L}\p{M}\p{N}_-]+/u))
    .filter(
      (v) =>
        ONE_WORD.test(v) && !NUMBER.test(v) && !commands.has(v.toLowerCase()),
    );
  let changed = false;
  // RECAP_LEAK's quotes are the words of the GM's text that counted, quoted so the GM can rewrite
  // them: it refuses for a hidden thing whatever the quotes say, so only what the lens would
  // change in them is left out
  const ended = (hint: string | null) =>
    !gmReply
      ? hint || null
      : !hint
        ? GM_REPLY_WHOLE
        : `${hint}${/[.!?]$/.test(hint) ? "" : "."} ${GM_REPLY_WHOLE}`;
  const blank = (label: string | undefined) =>
    label === undefined ? "“…”" : `“…” (${label})`;
  if (e.code === "RECAP_LEAK") {
    const message = e.message.replace(QUOTED, (span, quoted: string) =>
      masks(quoted) ? blank(shared(quoted)) : span,
    );
    return message === e.message
      ? e
      : bardoError(e.code, message, ended(e.hint));
  }
  const unquote = (text: string) => {
    const marked = whole.reduce(
      (t, { value, i }) =>
        t.replace(
          new RegExp(apart(value.normalize("NFC")), "giu"),
          mark("value", i),
        ),
      text.normalize("NFC"),
    );
    const quotes: string[] = [];
    const out = single
      .reduce((t, v) => t.replace(bare(v), "…"), marked)
      .replace(QUOTED, (span, quoted: string) => {
        const m = VALUE.exec(quoted);
        const label =
          m === null ? shared(quoted) : typed[index(m[1] ?? "")]?.label;
        quotes.push(label !== undefined || masks(quoted) ? blank(label) : span);
        return mark("quote", quotes.length - 1);
      })
      .replace(STRAY, (run) =>
        VALUE.test(run) || shared(run) !== undefined ? "…" : run,
      )
      .replace(VALUES, "…")
      .replace(QUOTES, (_, c: string) => quotes[index(c)] ?? "")
      // a flag's own value needs no label saying which flag: `--until “…” (--until)`
      .replace(/(--[a-z][a-z-]*) “…” \(\1\)/g, "$1 “…”");
    if (out !== text) changed = true;
    return out;
  };
  const message = unquote(e.message);
  const hint = e.hint === null ? null : unquote(e.hint);
  return changed ? bardoError(e.code, message, ended(hint)) : e;
};

export const GM_REPLY_WHOLE = "--gm-reply gives the whole reply.";

/** A command's result: `Success` as it comes out of the command, `Printable` once the text is final. */
export type Outcome<S = Success> =
  | { readonly ok: true; readonly success: S }
  | { readonly ok: false; readonly error: BardoError };

export type Printed = Outcome<Printable>;

const printed = (success: Printable): Printed => ({ ok: true, success });
const failed = (error: BardoError): Printed => ({ ok: false, error });

// a player's reply names no event number: the campaign's would shift when a hidden event came
// before it, and the view's own may not be buildable here (#96)
const recordedSuccess = (
  c: Recorded,
  code: string,
  gm: boolean,
): Printable => ({
  command: c.command,
  revision: c.seq,
  data: null,
  warnings: [
    {
      code: "OUTPUT_FAILED",
      message: `The change was recorded${gm ? ` as event ${c.seq}` : ""}, but its output could not be shown (${code}). Do not run the command again: bardo history shows what happened.`,
    },
  ],
  text: gm ? `Recorded (event ${c.seq}).` : "Recorded.",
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
  gm: boolean,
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
        outcome: printed(recordedSuccess(recorded, "INTERNAL", gm)),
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

/**
 * What a player's reply counts by its view (#96): its `revision` (how many events the party view
 * saw a line of, up to the latest one, as its own history numbers them, or 0), and the ids it
 * names. `ev-N` and `r-N` carry the campaign's own counter, so a hidden event or roll would move
 * them: `ids` prints them by the view's numbers, and only where Bardo put one, never in a string
 * the player or the GM typed (an entity id `r-7`, a record's text).
 */
interface ViewCount {
  readonly revision: number;
  /** Rewrites the id fields of a reply's data or warnings; remembers each id it rewrote. */
  readonly ids: (value: unknown) => unknown;
  /** A text or message of the same reply: only the ids `ids` rewrote, exactly. */
  readonly textIds: (text: string) => string;
}
const noIds: ViewCount = { revision: 0, ids: (v) => v, textIds: (t) => t };

const ROLL_EXACT = /^r-\d+(?:-\d+|-w\d+)?$/;
const EVENT_EXACT = /^ev-\d+$/;
const ID_TOKENS = /\b(?:r-\d+(?:-\d+|-w\d+)?|ev-\d+)\b/g;
// Where Bardo puts an id in a reply's data, by path from the data's root (`[]` is an array's
// element). Matching by key name alone would also take a map whose keys the user chose (facts,
// counters, conditions, profile fields), so only these exact paths are rewritten. The list is
// every path an id-shaped value took in any command's reply over the whole CLI test suite
// (traced), checked against the commands' output types. Not here: `events[].id` and
// `searchHits[].id`, which history, brief and search print by the view's number already, and
// entity ids and values someone typed.
const ROLL_PATHS = new Set([
  "id", // roll, only beside its `expr` (an entity's reply has an `id` too)
  "roll", // item roll
  "oracleRoll",
  "voided[]",
  "attacker.id",
  "defender.id",
  "rolls[].id",
  "rolls[].rerollOf",
  "events[].rolls[]",
  "events[].rerollOf",
  "draftRolls[].id",
  "effects.rolls[].id",
  "effects.applied[].roll",
  "periods[].roll",
  "periods[].applied[].roll",
  "madeStats[].roll",
  "tablePicks[].pickRoll",
  "tablePicks[].pickNested[].pickRoll",
]);
const EVENT_PATHS = new Set(["event"]);
// the warnings of a reply, and of `check`'s data, whose messages name rolls by id
const NAMED_PATHS = new Set(["[]", "warnings[]", "errors[]"]);
// warnings whose message names rolls by id, which Bardo wrote
const ROLL_WARNINGS = new Set([
  "REROLL",
  "LABELLED_REPEAT",
  "ROLL_WITHOUT_REASON",
]);

const viewCount = (
  store: Store,
  party: { readonly lens: Lens; readonly claims: readonly Claim[] },
  as: string | undefined,
) =>
  Effect.gen(function* () {
    // a character's view (--as, --for) counts what that character saw, as its own history does
    const built =
      as === undefined
        ? party
        : yield* viewLens(store, { kind: "character", id: as }, "optional");
    if (built === null) return noIds;
    const logs = yield* Effect.result(store.logs);
    if (logs._tag === "Failure") return noIds;
    const log = sightLogOf(built.lens, {
      events: logs.success.events.lines,
      dice: logs.success.dice.lines,
      claims: built.claims,
    });
    const view = as === undefined ? "party" : "character";
    const num = printedNumber(log, view);
    const roll = printedRoll(log, view);
    const seen = log.filter((s) => s.sight.line !== null).at(-1);
    const real = new Set(
      logs.success.dice.lines.flatMap((d) => (d.type === "roll" ? [d.id] : [])),
    );
    const printed = new Map<string, string>();
    const put = (raw: string, shown: string) => {
      printed.set(raw, shown);
      return shown;
    };
    const field = (path: string, v: string): string => {
      if (ROLL_PATHS.has(path) && ROLL_EXACT.test(v)) return put(v, roll(v));
      if (EVENT_PATHS.has(path) && EVENT_EXACT.test(v))
        return put(v, `ev-${num(Number(v.slice(3)))}`);
      return v;
    };
    const ids = (value: unknown, path = ""): unknown => {
      if (typeof value === "string") return field(path, value);
      if (Array.isArray(value)) return value.map((x) => ids(x, `${path}[]`));
      if (typeof value !== "object" || value === null) return value;
      const o = value as Record<string, unknown>;
      const named =
        NAMED_PATHS.has(path) &&
        typeof o.code === "string" &&
        ROLL_WARNINGS.has(o.code);
      return Object.fromEntries(
        Object.entries(o).map(([k, v]) => [
          k,
          typeof v === "string" && k === "message" && named
            ? v.replace(ID_TOKENS, (m) => (real.has(m) ? put(m, roll(m)) : m))
            : path === "" && k === "id" && !("expr" in o)
              ? v
              : ids(v, path === "" ? k : `${path}.${k}`),
        ]),
      );
    };
    const textIds = (text: string) =>
      text.replace(ID_TOKENS, (m) => printed.get(m) ?? m);
    return { revision: seen === undefined ? 0 : num(seen.seq), ids, textIds };
  });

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
      o = { ok: true, success: recordedSuccess(recorded, o.error.code, gm) };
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
        gm,
      ).outcome;
    const built = yield* Effect.result(
      viewLens(
        lensing.store,
        { kind: "party" },
        lensing.tolerant ? "tolerant" : "fail-closed",
      ),
    );
    const viewing = built._tag === "Success" ? built.success : null;
    if (viewing === null) {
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
          revision: 0,
          data: null,
          warnings: [
            {
              code: "VIEW_UNAVAILABLE",
              message:
                "The command was recorded, but the party view could not be built afterwards, so its output is withheld. Run bardo check.",
            },
          ],
          text: "Done.",
        });
      return failed(bardoError("BAD_FILE", undefined, UNVIEWABLE));
    }
    const { lens } = viewing;
    if (!o.ok)
      o = {
        ok: false,
        error: typedRefusal(
          unreadRefusal(o.error),
          lensing.invocation,
          (t) => lens.redact(t) !== t,
        ),
      };
    // a player's reply counts the events its view saw (a GM's reply, --gm or --gm-reply, returned
    // above with the campaign's count). --as names a character everywhere; --for only in brief
    // (elsewhere it is a duration: 10m, 7d)
    const typed = lensing.invocation().typed;
    const as =
      typed.find((t) => t.label === "--as")?.value ??
      (o.ok && o.success.command === "brief"
        ? typed.find((t) => t.label === "--for")?.value
        : undefined);
    const { revision, ids, textIds } = yield* viewCount(
      lensing.store,
      viewing,
      as,
    );
    const r = rendered(
      sanitizeOutcome(o, (k) => lens.redact(k)),
      (d) => ids(redactStrings(lens, d)),
      recorded,
      false,
      true,
    );
    const p = r.outcome;
    if (!p.ok)
      return failed(
        new BardoError(errorShown(p.error, (t) => textIds(lens.redact(t)))),
      );
    const s = p.success;
    const pathsHidden = hidesPath(lens, s.data) || hidesPath(lens, s.warnings);
    // data and warnings first: the texts and errors name only the ids they rewrote
    const data = ids(redactDeep(lens, s.data));
    const warnings = ids(redactWarnings(lens, s.warnings)) as typeof s.warnings;
    return printed({
      ...s,
      revision,
      ...(s.error === undefined
        ? {}
        : {
            error: errorShown(s.error, (t) => textIds(lens.redact(t))),
          }),
      data,
      warnings: [...warnings, ...(pathsHidden ? [PATHS_HIDDEN] : [])],
      text: r.fromData
        ? lastNet(lens, s.text, r.marked)
        : textIds(lens.redact(s.text)),
    });
  });
