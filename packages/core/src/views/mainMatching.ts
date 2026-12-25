import type { EntityHeader } from "../entity/entityFile.ts";
import { groupAt } from "../guards.ts";
import { nameStamp } from "../knowledge/knowledge.ts";
import { nameToken, outsideTokens } from "../sight/sight.ts";
import { escapeRe, stripControl } from "../text.ts";
import type { Entity } from "../world.ts";

// The matching of hidden names and secret values as it was before issue #68, kept verbatim here. A
// player view runs it first (Lens.redact), then the variant matching of lens.ts on what it left, so
// a view never shows what the old matching hid; and a sight is written with it alone
// (Lens.tokenize), so a stored sight is the same bytes whichever version wrote it. Do not make this
// read a variant of a name as the name: variants are the second matching's.

const HIDDEN = "[hidden]";
const key = (s: string) => stripControl(s).normalize("NFC").toLowerCase();
const BEFORE = "(?<![\\p{L}\\p{N}])(?<![\\p{L}\\p{N}]_+)(?<!\\p{N}[.,])";
const AFTER = "(?![\\p{L}\\p{N}])(?!_+[\\p{L}\\p{N}])(?![.,]\\p{N})";

interface Keep {
  readonly core: string;
  readonly at: number;
}
const WORDISH = /[\p{L}\p{N}_]/u;
const NUMERIC = /^[+-]?\p{N}+(?:[.,]\p{N}+)?$/u;
const PART_BEFORE = /(?:[\p{L}\p{N}_]-|\p{N}:)$/u;
const PART_AFTER = /^(?:-[\p{L}\p{N}]|:\p{N})/u;
const spacedRe = (term: string) => escapeRe(term).replaceAll(" ", "\\s+");
const inBookkeeping = (text: string, at: number, word: string) =>
  NUMERIC.test(word) &&
  (PART_BEFORE.test(text.slice(Math.max(0, at - 2), at)) ||
    PART_AFTER.test(text.slice(at + word.length, at + word.length + 2)));
const ARTICLE_BEFORE = /(^|[^\p{L}\p{N}_])(a|an|the)(\s+)$/iu;
const STARTS_WITH_ARTICLE = /^(a|an|the)\s/i;
const normalName = (s: string) => stripControl(s).normalize("NFC");
const NAME_WORD = /[\p{L}\p{N}]+/gu;
const runsOf = (s: string) =>
  [...normalName(s).matchAll(NAME_WORD)].map((m) => m[0]);
const withoutArticle = (s: string) =>
  s
    .replace(/^\s*(a|an|the)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
const nameKeysOf = (h: EntityHeader) =>
  [h.id, h.name, ...(h.aliases ?? [])].flatMap((n) => [
    key(n.trim()),
    ...runsOf(n).map(key),
  ]);

interface ReplaceOptions {
  readonly bookkeeping?: boolean;
  readonly skip?: (term: string) => boolean;
}

function replacer(
  terms: ReadonlyMap<string, string>,
  keeps: ReadonlyMap<string, readonly Keep[]> = new Map(),
  cased: ReadonlyMap<string, readonly boolean[]> = new Map(),
  nameOnly: ReadonlySet<string> = new Set(),
) {
  if (terms.size === 0)
    return (
      text: string,
      _get?: (term: string, asWord: boolean) => string | null,
      _opts?: ReplaceOptions,
    ) => text.normalize("NFC");
  const sorted = [...terms.keys()].sort((a, b) => b.length - a.length);
  const re = new RegExp(
    // a space in a term meets the wrap or doubled space prose may hold there
    `${BEFORE}(?:${sorted.map(spacedRe).join("|")})${AFTER}`,
    "giu",
  );
  const termOf = (m: string) => {
    const k = key(m);
    return terms.has(k)
      ? k
      : sorted.find((t) => new RegExp(`^${spacedRe(t)}$`, "iu").test(m));
  };
  const fits = (text: string, at: number, k: Keep) => {
    const start = at - k.at;
    const end = start + k.core.length;
    if (start < 0 || end > text.length) return false;
    if (key(text.slice(start, end)) !== key(k.core)) return false;
    return (
      !WORDISH.test(text.slice(start - 1, start) || " ") &&
      !WORDISH.test(text.slice(end, end + 1) || " ")
    );
  };
  return (
    input: string,
    get?: (term: string, asWord: boolean) => string | null,
    opts: ReplaceOptions = {},
  ) => {
    const text = input.normalize("NFC");
    const split = nameOnly.size > 0 && stripControl(text) !== text;
    let out = "";
    let last = 0;
    for (const m of text.matchAll(re)) {
      const at = m.index;
      const word = m[0];
      const t = termOf(word);
      if (
        t !== undefined &&
        (keeps.get(t) ?? []).some((k) => fits(text, at, k))
      )
        continue;
      if (t !== undefined && opts.skip?.(t)) continue;
      if (
        t !== undefined &&
        nameOnly.has(t) &&
        (split || !/^\p{Lu}/u.test(word))
      )
        continue;
      if (opts.bookkeeping && inBookkeeping(text, at, word)) continue;
      if (at > 0 && key(text.slice(at - 1, at + word.length + 1)) === HIDDEN)
        continue;
      const caps = t === undefined ? undefined : cased.get(t);
      const asWord =
        caps !== undefined &&
        runsOf(word).some((r, i) => caps[i] === true && !/^\p{Lu}/u.test(r));
      const got =
        t === undefined
          ? undefined
          : get
            ? get(t, asWord)
            : asWord
              ? undefined
              : terms.get(t);
      if (got === null) continue;
      let rep = got ?? HIDDEN;
      let head = text.slice(last, at);
      const art = ARTICLE_BEFORE.exec(head);
      if (art && STARTS_WITH_ARTICLE.test(rep)) {
        const article = groupAt(art, 2);
        head = head.slice(
          0,
          head.length - article.length - groupAt(art, 3).length,
        );
        if (/^\p{Lu}/u.test(article))
          rep = rep.charAt(0).toUpperCase() + rep.slice(1);
      }
      out += head + rep;
      last = at + word.length;
    }
    return out + text.slice(last);
  };
}

interface Hiding {
  readonly id: string;
  readonly names: readonly string[];
  readonly shownAs?: string;
  readonly secrets: readonly string[];
  readonly of?: string;
}

/** What the lens worked out that the matching before #68 reads the same way. */
export interface MainMatchingWorld {
  readonly entities: ReadonlyMap<string, Entity>;
  /** The protections, normalized (normalProtected). */
  readonly all: readonly Hiding[];
  readonly lifted: (p: Hiding) => boolean;
  readonly knows: (id: string) => boolean;
  readonly learnedOf: (secret: string, p: Hiding) => boolean;
  readonly idRevealsName: (h: {
    id: string;
    name: string;
    aliases: string[];
    shownAs: string;
  }) => boolean;
  readonly nameWords: (name: string) => string[];
  /** Bardo's own words (PROTOCOL_WORDS). */
  readonly protocolWords: ReadonlySet<string>;
}

/** What the lens before #68 does with a text. */
export interface MainMatching {
  readonly tokenize: (text: string) => string;
  readonly redact: (
    text: string,
    how?: { readonly bookkeeping?: boolean; readonly fixedWords?: boolean },
  ) => string;
}

/**
 * Lens.tokenize as the matching before #68 wrote it: each hidden name as its entity's name token,
 * every other name and secret value as it is written, a name two entities hide behind as it reads.
 */
export function mainMatching(world: MainMatchingWorld): MainMatching {
  const { all, lifted, knows, learnedOf } = world;
  const nameKey = (n: string) => key(n.trim());
  const secrets = new Map<string, string>();
  for (const p of all)
    for (const t of p.secrets)
      if (t !== "" && !learnedOf(t, p)) secrets.set(key(t), HIDDEN);
  const hideSecrets = replacer(secrets);
  const terms = new Map(secrets);
  const kinds = new Map<string, string>();
  const tokenOf = new Map<string, string | null>();
  const cased = new Map<string, readonly boolean[]>();
  const knownWords = new Set<string>();
  const hiddenKeys = new Set(
    all.flatMap((p) =>
      p.shownAs === undefined
        ? []
        : p.names.flatMap((n) => [nameKey(n), ...runsOf(n).map(key)]),
    ),
  );
  const knownNames: string[] = [];
  for (const [id, e] of world.entities)
    if (nameKeysOf(e.header).some((k) => hiddenKeys.has(k)) && knows(id)) {
      for (const k of nameKeysOf(e.header)) knownWords.add(k);
      for (const n of [e.header.name, ...(e.header.aliases ?? [])])
        knownNames.push(normalName(n));
    }
  for (const p of all) {
    if (p.shownAs === undefined || lifted(p)) continue;
    const shown = hideSecrets(p.shownAs);
    const [name = p.id, ...aliases] = p.names;
    const reveals = world.idRevealsName({
      id: p.id,
      name,
      aliases,
      shownAs: p.shownAs,
    });
    for (const n of reveals ? [...p.names, p.id] : p.names)
      if (nameKey(n) !== "" && !secrets.has(nameKey(n))) {
        const k = nameKey(n);
        const was = tokenOf.get(k);
        const other =
          knownWords.has(k) ||
          (was !== undefined && was !== p.id && terms.get(k) !== shown);
        terms.set(k, other ? HIDDEN : shown);
        if (/^\p{Lu}/u.test(n.trim()))
          cased.set(
            k,
            runsOf(n).map((r) => /^\p{Lu}/u.test(r)),
          );
        kinds.set(k, world.entities.get(p.id)?.header.kind ?? "");
        tokenOf.set(
          k,
          !knownWords.has(k) && (was === undefined || was === p.id)
            ? p.id
            : null,
        );
      }
  }
  const nameOnly = new Set<string>();
  for (const p of all) {
    if (p.shownAs === undefined || lifted(p)) continue;
    for (const k of p.names.flatMap(world.nameWords).map(key)) {
      if (secrets.has(k) || knownWords.has(k) || tokenOf.get(k) === p.id)
        continue;
      if (!terms.has(k)) nameOnly.add(k);
      else if (!nameOnly.has(k)) tokenOf.set(k, null);
      terms.set(k, HIDDEN);
    }
  }
  const keeps = new Map<string, Keep[]>();
  const keep = (k: string, core: string, at: number) =>
    keeps.set(k, [...(keeps.get(k) ?? []), { core, at }]);
  const own = new Map<string, Set<string>>();
  for (const p of all) {
    if (p.shownAs === undefined || lifted(p)) continue;
    const names = p.names
      .map(nameKey)
      .filter((k) => terms.get(k) !== undefined);
    own.set(p.id, new Set([...(own.get(p.id) ?? []), ...names]));
    const core = withoutArticle(p.shownAs).normalize("NFC");
    for (const k of names) {
      const at = new RegExp(`${BEFORE}${escapeRe(k)}${AFTER}`, "iu").exec(
        core,
      )?.index;
      if (at !== undefined) keep(k, core, at);
    }
  }
  const nameRe =
    terms.size === 0
      ? null
      : new RegExp(
          `${BEFORE}(?:${[...terms.keys()]
            .sort((a, b) => b.length - a.length)
            .map(escapeRe)
            .join("|")})${AFTER}`,
          "giu",
        );
  const ids = new Set([...world.entities.keys(), ...all.map((p) => p.id)]);
  if (nameRe !== null)
    for (const id of ids) {
      if (terms.has(key(id))) continue;
      for (const m of id.matchAll(nameRe)) {
        const k = key(m[0]);
        if (secrets.has(k) || nameOnly.has(k)) continue;
        if (own.get(id)?.has(k) || (world.entities.has(id) && knows(id)))
          keep(k, id, m.index);
        else terms.set(key(id), HIDDEN);
      }
    }
  if (nameRe !== null)
    for (const n of knownNames)
      for (const m of n.matchAll(nameRe)) {
        const k = key(m[0]);
        if (!secrets.has(k) && m[0].length < n.length) keep(k, n, m.index);
      }
  const base = replacer(terms, keeps, cased, nameOnly);
  const termsIn = (text: string, opts: ReplaceOptions = {}) => {
    const found: string[] = [];
    base(
      text,
      (t) => {
        found.push(t);
        return "";
      },
      opts,
    );
    return found;
  };
  const deps = new Map([...terms].map(([k, v]) => [k, termsIn(v)]));
  const colour = new Map<string, "open" | "done">();
  const looping = new Set<string>();
  const visit = (k: string): boolean => {
    const c = colour.get(k);
    if (c === "done") return looping.has(k);
    if (c === "open") return true;
    colour.set(k, "open");
    let loops = false;
    for (const d of deps.get(k) ?? []) if (visit(d)) loops = true;
    colour.set(k, "done");
    if (loops) looping.add(k);
    return loops;
  };
  for (const k of [...terms.keys()].sort()) visit(k);
  const fallback = (k: string) => {
    const f = kinds.get(k) === "place" ? "somewhere" : "someone";
    return terms.has(f) ? HIDDEN : f;
  };
  const resolved = new Map<string, string>();
  const shownOrHidden = (k: string, asWord: boolean) =>
    asWord ? HIDDEN : resolve(k);
  const resolve = (k: string): string => {
    const done = resolved.get(k);
    if (done !== undefined) return done;
    let r = looping.has(k)
      ? fallback(k)
      : base(terms.get(k) ?? HIDDEN, shownOrHidden);
    if (termsIn(r).length) r = fallback(k);
    resolved.set(k, r);
    return r;
  };
  const fixedNames = new Set(
    [...terms.keys()].filter(
      (k) => !secrets.has(k) && world.protocolWords.has(k),
    ),
  );
  const redact: MainMatching["redact"] = (text, how = {}) => {
    const opts: ReplaceOptions = {
      bookkeeping: how.bookkeeping === true,
      ...(how.fixedWords ? { skip: (t: string) => fixedNames.has(t) } : {}),
    };
    let out = base(text, shownOrHidden, opts);
    for (let i = 0; i < 3 && termsIn(out, opts).length; i++)
      out = base(out, shownOrHidden, opts);
    return termsIn(out, opts).length ? base(out, () => HIDDEN, opts) : out;
  };
  const tokenize = (text: string) =>
    outsideTokens(text, (part) =>
      base(part, (t, asWord) => {
        const id = tokenOf.get(t);
        if (id === undefined) return null;
        return id === null
          ? shownOrHidden(t, asWord)
          : nameToken(id, nameStamp(t), asWord);
      }),
    );
  return { tokenize, redact };
}
