import {
  type Claim,
  deepFreeze,
  ENTITY_FOLDERS,
  type Entity,
  EntityFileError,
  type EntityHeader,
  type FileStamp,
  type GateWorld,
  gatePhase,
  INDEX_SHARDS,
  type IndexEntry,
  isSafePath,
  isValidId,
  type Knowledge,
  type KnowledgeParse,
  knowledgePath,
  type LogRead,
  MAX_ENTITIES,
  mirroredPhase,
  parseConfig,
  parseDiceLine,
  parseEntityFile,
  parseEventLine,
  parseKnowledge,
  parseShard,
  parseUndoBlob,
  readLog,
  SESSION_ZERO_PATH,
  SHARED_FOLDER,
  type Sha256,
  sameStamp,
  settled,
  setupPhase,
  shardNumber,
  shardPath,
  skippedProtection,
  sortClaims,
  splitPartyFiles,
  strictHeaderId,
  undoBlobPath,
} from "@bardo/core";
import { Effect, type FileSystem, type Path } from "effect";
import { type BardoError, bardoError } from "./errors.ts";
import {
  capOf,
  isUnder,
  MAX_LOG_BYTES,
  readBounded,
  resolved,
  stampOf,
} from "./files.ts";
import { sha256Hex } from "./hash.ts";
import { parseState, type State } from "./journal.ts";
import {
  DICE,
  EVENTS,
  fileFailure,
  INDEX_MADE,
  internal,
  isEntityPath,
  isTag,
  JOURNAL,
  nonFileHint,
  onFile,
  STATE,
  type StoreOptions,
} from "./storeBase.ts";

/** How long ago a file must have last changed for its stamp to stand for its text in the index. */
const INDEX_SETTLE_MS = 2000;
const STEADY_FILES: ReadonlySet<string> = new Set([
  "bardo.json",
  STATE,
  EVENTS,
  DICE,
]);

/**
 * What this process last parsed of a file, by its path: a log (core readLog parses only what was
 * appended since), a knowledge file or an entity file (parsed again only when its text changed).
 * Each result is frozen, so every reader shares it. The least recently used are dropped past
 * `files` files or `chars` characters of their texts.
 */
export const keeper = (limits: {
  readonly files: number;
  readonly chars: number;
}) => {
  const parses = new Map<string, { readonly text: string }>();
  let chars = 0;
  return <T extends { readonly text: string }>(
    file: string,
    make: (prev: T | undefined) => T,
  ): T => {
    const prev = parses.get(file) as T | undefined;
    const v = make(prev);
    if (prev !== undefined) chars -= prev.text.length;
    parses.delete(file);
    parses.set(file, v);
    chars += v.text.length;
    if (parses.size <= limits.files && chars <= limits.chars) return v;
    for (const [old, kept] of parses) {
      if (parses.size <= limits.files && chars <= limits.chars) break;
      parses.delete(old);
      chars -= kept.text.length;
    }
    return v;
  };
};
/** Logs and knowledge files: 64 files and some 64 million characters, a few campaigns' worth. */
const keptFile = keeper({ files: 64, chars: 64 * 1024 * 1024 });
/** Entity files: some 16 million characters of text, a few campaigns' worth (tens of MB). */
const keptEntity = keeper({ files: 4 * MAX_ENTITIES, chars: 16 * 1024 * 1024 });
/** Index shards: a few campaigns' worth. */
const keptShard = keeper({ files: 4 * INDEX_SHARDS, chars: 64 * 1024 * 1024 });
export const parsedLog = <T>(
  file: string,
  text: string,
  parse: (line: string) => T | null,
): LogRead<T> =>
  keptFile<LogRead<T>>(file, (prev) => readLog(prev ?? null, text, parse));
/** `parse` of `text`, again only when the text of `file` changed since it was last parsed. */
const parsedText = <T>(
  kept: ReturnType<typeof keeper>,
  file: string,
  text: string,
  parse: (text: string) => T,
): T =>
  kept<{ readonly text: string; readonly parsed: T }>(file, (prev) =>
    prev?.text === text ? prev : { text, parsed: deepFreeze(parse(text)) },
  ).parsed;
export const parsedKnowledge = (file: string, text: string): KnowledgeParse =>
  parsedText(keptFile, file, text, parseKnowledge);

/** Whether an unreadable entity file may be read past: by its path and the id its header states. */
export type PastTest = (rel: string, id: string) => boolean;

const stemOf = (rel: string) => rel.slice(rel.indexOf("/") + 1, -".md".length);

const passes = (
  skip: PastTest | null,
  rel: string,
  text: string | null | undefined,
): text is string => {
  if (typeof text !== "string" || skip === null) return false;
  const id = strictHeaderId(text);
  return (
    id !== null &&
    id === stemOf(rel) &&
    skippedProtection(text) !== null &&
    skip(rel, id)
  );
};

/**
 * The entity files as they are now, through the index: a file whose stamp is the one its entry
 * recorded is not read; any other is read, hashed and parsed (once per text in this process).
 * `entries` is what the index should say of each file on disk. With `overlay`, the files a
 * plan writes are read from it instead, as the plan leaves them.
 */
export interface Loaded {
  readonly map: Map<string, Entity>;
  readonly paths: Set<string>;
  readonly entries: Map<string, IndexEntry>;
  readonly shards: ReadonlyMap<number, readonly IndexEntry[] | null>;
  /** Files read past on purpose (pastUnreadable): those that cannot be read. */
  readonly skipped: readonly {
    readonly path: string;
    readonly text: string;
    readonly error: unknown;
  }[];
  /** GM-only files that share an id with the party's file, read past by a party view (splitPartyFiles). */
  readonly copies: readonly {
    readonly path: string;
    readonly text: string;
  }[];
}

export type Reader = ReturnType<typeof readerOf>;

/** Reading the campaign, cached and size-capped, and what the command read of it. */
export const readerOf = (
  root: string,
  options: StoreOptions,
  fs: FileSystem.FileSystem,
  path: Path.Path,
) => {
  const now = options.now ?? (() => new Date());
  const fault = options.fault ?? (() => Effect.void);
  // a plain relative path (the store's own names) is joined without path.join's work
  const rootDir = path.join(root, ".");
  const rootPrefix = rootDir.endsWith(path.sep) ? rootDir : rootDir + path.sep;
  const plain = /^(?!\.{1,2}(?:\/|$))[^/\\]+(?:\/(?!\.{1,2}(?:\/|$))[^/\\]+)*$/;
  const abs = (rel: string) =>
    plain.test(rel)
      ? rootPrefix + (path.sep === "/" ? rel : rel.split("/").join(path.sep))
      : path.join(root, ...rel.split("/"));
  /** What the command read of each file it may write, compared again under the lock. */
  const reads = new Map<string, string | null>();
  const listings = new Map<string, string>();
  const texts = new Map<string, string | null>();

  /**
   * The file's text through `decode`, or null when there is none. A file over a parser's cap
   * comes back as its first cap + 1 bytes, which that parser refuses as too large; any other
   * file over its cap, and anything that is not a regular file, is refused here.
   */
  let rootResolved: string | null = null;
  const campaignRoot = () => {
    rootResolved ??= resolved(root) ?? root;
    return rootResolved;
  };
  const readCapped = (rel: string, decode: (b: Buffer) => string) => {
    try {
      return readCappedNow(rel, decode);
    } catch (e) {
      throw fileFailure(rel, "read", e);
    }
  };
  const readCappedNow = (rel: string, decode: (b: Buffer) => string) => {
    const real = resolved(abs(rel));
    if (real === null) return null;
    if (!isUnder(campaignRoot(), real))
      throw bardoError(
        "BAD_FILE",
        `${rel} leads outside the campaign through a symbolic link.`,
        "Replace the link with a real file or folder.",
        rel,
      );
    const cap = capOf(rel, logCap);
    const r = readBounded(real, cap.bytes, cap.parsed);
    if (r.kind === "absent") return null;
    if (r.kind === "not-file")
      throw bardoError(
        "BAD_FILE",
        `${rel} is not a regular file.`,
        nonFileHint(rel),
        rel,
      );
    if (r.over && !cap.parsed)
      throw bardoError(
        "BAD_FILE",
        `${rel} is larger than ${Math.floor(cap.bytes / (1024 * 1024))} MB.`,
        "Fix the file by hand, then run bardo check.",
        rel,
      );
    // the same bytes read again (a commit reads the log once per phase) give the same string, which
    // readLog takes as its own without comparing or parsing it again
    const last = decoded.get(rel);
    if (last?.decode === decode && last.bytes.equals(r.bytes)) return last.text;
    const text = decode(r.bytes);
    decoded.set(rel, { bytes: r.bytes, decode, text });
    return text;
  };
  const decoded = new Map<
    string,
    { bytes: Buffer; decode: (b: Buffer) => string; text: string }
  >();
  const utf8Text = (b: Buffer) => utf8.decode(b);
  const rawText = (b: Buffer) => utf8.decode(b);
  const utf8 = new TextDecoder();
  // Bardo's own files and bardo.json, and the folders' listings, are read once per phase: before
  // the lock, under it while the command decides, and again after the decision, from which the
  // commit decides the rest. The store's writes forget them, and each write reads the disk (onDisk).
  const steady = new Map<string, string | null>();
  const steadyListings = new Map<string, readonly string[]>();
  /** The entities as this phase loaded them (loadEntities), until a write or the phase ends. */
  let loaded: Loaded | null = null;
  const forget = (rel: string) => {
    steady.delete(rel);
    steadyListings.delete(rel.slice(0, Math.max(0, rel.lastIndexOf("/"))));
    if (isEntityPath(rel) || shardNumber(rel) !== null) loaded = null;
  };
  const forgetAll = () => {
    steady.clear();
    steadyListings.clear();
    texts.clear();
    loaded = null;
  };
  const readRaw = (rel: string) =>
    Effect.try({
      try: () => {
        const kept = steady.get(rel);
        if (kept !== undefined) return kept;
        const text = readCapped(rel, utf8Text);
        if (STEADY_FILES.has(rel) || shardNumber(rel) !== null)
          steady.set(rel, text);
        return text;
      },
      catch: internal,
    });

  /**
   * The file as it is on disk now, past what this phase read of it: what a commit writes over,
   * skips or appends to is decided from it, so a hand edit made while the command decided is
   * never written over or appended to unseen.
   */
  const onDisk = (rel: string) =>
    Effect.suspend(() => {
      steady.delete(rel);
      return readRaw(rel);
    });

  const read = (rel: string) =>
    Effect.gen(function* () {
      if (!isSafePath(rel))
        return yield* bardoError("INTERNAL", `Unsafe path ${rel}.`);
      const text = yield* readRaw(rel);
      if (!reads.has(rel)) reads.set(rel, text);
      return text;
    });

  /** A folder's Markdown names, after checking the folder does not lead out of the campaign. */
  const listRaw = (folder: string) =>
    Effect.suspend(() => {
      const kept = steadyListings.get(folder);
      return kept === undefined
        ? listFolder(folder).pipe(
            Effect.tap((names) =>
              Effect.sync(() => steadyListings.set(folder, names)),
            ),
          )
        : Effect.succeed([...kept]);
    });
  const listFolder = (folder: string) =>
    Effect.gen(function* () {
      const real = yield* Effect.try({
        try: () => resolved(abs(folder)),
        catch: (e) => fileFailure(`${folder}/`, "read", e),
      });
      if (real !== null && !isUnder(campaignRoot(), real))
        return yield* bardoError(
          "BAD_FILE",
          `${folder}/ leads outside the campaign through a symbolic link.`,
          "Replace the link with a real folder.",
        );
      return yield* fs.readDirectory(abs(folder)).pipe(
        Effect.map((names) =>
          names.filter((n) => n.endsWith(".md") && !n.startsWith(".")).sort(),
        ),
        Effect.catchIf(
          (e) => isTag(e, "NotFound"),
          (): Effect.Effect<string[]> => Effect.succeed([]),
        ),
        Effect.mapError((e) => fileFailure(`${folder}/`, "read", e)),
      );
    });

  const listMarkdown = (folder: string) =>
    listRaw(folder).pipe(
      Effect.tap((names) =>
        Effect.sync(() => {
          if (!listings.has(folder)) listings.set(folder, names.join("/"));
        }),
      ),
    );
  const config = Effect.gen(function* () {
    const text = yield* read("bardo.json");
    if (text === null) return yield* bardoError("NO_CAMPAIGN");
    const c = parseConfig(text);
    if (!c.ok)
      return yield* c.newer
        ? bardoError(
            "CAMPAIGN_TOO_NEW",
            c.message,
            "Update Bardo (pnpm add -g @bardo-ttrpg/cli), then run the command again.",
          )
        : bardoError("BAD_CAMPAIGN", c.message, "Fix bardo.json by hand.");
    return c.config;
  });

  const parseEntity = (rel: string, text: string): Entity | null => {
    try {
      const { header, body } = parseEntityFile(text);
      if (!header) return null;
      return { path: rel, header, body };
    } catch (e) {
      if (e instanceof EntityFileError)
        throw bardoError(
          "BAD_FILE",
          `${rel}: ${e.message}${e.line ? ` (line ${e.line})` : ""}`,
          "Fix the file by hand, then run bardo check.",
          rel,
        );
      throw e;
    }
  };

  /** A file of factions/ as an entity: a faction's alone, and never a failure (SHARED_FOLDER). */
  const sharedEntity = (rel: string, text: string): Entity | null => {
    try {
      const e = parseEntity(rel, text);
      return e?.header.kind === "faction" ? e : null;
    } catch {
      return null;
    }
  };

  // Synchronous node:fs on purpose: with a seeded world (2,000 files) the cost was per-file
  // overhead in the Effect file system, so entity folders are read in one pass.
  const readEntityFile = (rel: string): string | null => {
    const cached = texts.get(rel);
    return cached !== undefined ? cached : readEntityFileNow(rel);
  };
  /** The file as it is on disk now, past this phase's reads: what an index entry is built from. */
  const readEntityFileNow = (rel: string): string | null => {
    try {
      const text = readCapped(rel, rawText);
      texts.set(rel, text);
      return text;
    } catch (e) {
      texts.delete(rel);
      throw e;
    }
  };
  const parsedEntity = (
    rel: string,
    text: string,
    read: (rel: string, text: string) => Entity | null,
  ) => parsedText(keptEntity, abs(rel), text, (t) => read(rel, t));

  /** The index shards as this phase reads them: each one's entries, null for a damaged one. */
  const indexShards = Effect.gen(function* () {
    const shards = new Map<number, readonly IndexEntry[] | null>();
    for (let n = 0; n < INDEX_SHARDS; n++) {
      const rel = shardPath(n);
      const text = yield* readRaw(rel).pipe(Effect.orElseSucceed(() => ""));
      if (text === null) continue;
      shards.set(
        n,
        parsedText(keptShard, abs(rel), text, (t) =>
          parseShard(t, n, sha256Hex, INDEX_MADE),
        ),
      );
    }
    return shards;
  });

  /** Each entity file a command decided from: the hash of its text and the stamp it had then. */
  const seenEntities = new Map<
    string,
    { readonly hash: Sha256 | null; readonly stamp: FileStamp | null }
  >();
  const settleMs = options.settleMs ?? INDEX_SETTLE_MS;
  const logCap = options.logCapBytes ?? MAX_LOG_BYTES;
  const stampAt = (rel: string) =>
    Effect.try({
      try: () => stampOf(abs(rel)),
      catch: (e) => fileFailure(rel, "read", e),
    });

  /** An entity from an index entry: its body is read only when something asks for it. */
  const indexedEntity = (rel: string, header: EntityHeader): Entity => {
    let body: string | null = null;
    return Object.freeze({
      path: rel,
      header,
      get body() {
        if (body === null) {
          try {
            const text = readEntityFile(rel);
            body = text === null ? "" : parseEntityFile(text).body;
          } catch {
            body = "";
          }
        }
        return body;
      },
    });
  };

  /**
   * Whether a file that cannot be read may be read past (a party view skips one the party may
   * not see). Set by the command that opens the store, never by default: the test is asked
   * only after a read failed, and not again while it is being worked out.
   */
  let pastUnreadable: Effect.Effect<PastTest> | null = null;
  let pastCopies = false;
  let resolving = false;
  const pastUnreadableTest = Effect.suspend(() => {
    if (pastUnreadable === null || resolving)
      return Effect.succeed<PastTest | null>(null);
    resolving = true;
    return pastUnreadable.pipe(
      Effect.ensuring(
        Effect.sync(() => {
          resolving = false;
        }),
      ),
    );
  });

  const loadEntities = (opts: {
    readonly record: boolean;
    readonly overlay?: ReadonlyMap<string, string | null>;
    /** Read no copy of an id past, as a command that writes reads. */
    readonly strict?: boolean;
  }): Effect.Effect<Loaded, BardoError> =>
    Effect.gen(function* () {
      const overlay = opts.overlay;
      const listed: (readonly [string, readonly string[]])[] = [];
      for (const folder of ENTITY_FOLDERS)
        listed.push([
          folder,
          opts.record ? yield* listMarkdown(folder) : yield* listRaw(folder),
        ]);
      if (opts.record) {
        const files = listed.reduce((n, [, names]) => n + names.length, 0);
        if (files > MAX_ENTITIES)
          return yield* bardoError(
            "TOO_MANY_ENTITIES",
            `The entity folders hold ${files.toLocaleString("en-US")} Markdown files; Bardo reads at most ${MAX_ENTITIES.toLocaleString("en-US")}.`,
            `Remove or merge files in ${ENTITY_FOLDERS.map((f) => `${f}/`).join(", ")} by hand, then run bardo check.`,
          );
      }
      const shards = yield* indexShards;
      const indexed = new Map<string, IndexEntry>();
      for (const es of shards.values())
        for (const e of es ?? []) indexed.set(e.path, e);
      const nowMs = Date.now();
      const copiesGone = Effect.gen(function* () {
        const read = yield* Effect.result(config);
        const files: { path: string; text: string }[] = [];
        for (const [folder, names] of listed)
          for (const name of names) {
            const rel = `${folder}/${name}`;
            try {
              const text = readEntityFileNow(rel);
              if (text !== null) files.push({ path: rel, text });
            } catch {}
          }
        const { dropped } = splitPartyFiles(
          files,
          read._tag === "Success" ? read.success.party : [],
        );
        return new Set(dropped.map((f) => f.path));
      });
      const readAll = (
        skip: PastTest | null,
        gone: ReadonlySet<string> = new Set(),
      ) => {
        const copies: { path: string; text: string }[] = [];
        const map = new Map<string, Entity>();
        const paths = new Set<string>();
        const entries = new Map<string, IndexEntry>();
        const skipped: {
          path: string;
          text: string;
          error: unknown;
        }[] = [];
        const add = (rel: string, folder: string, entity: Entity | null) => {
          if (!entity) return;
          const dup = map.get(entity.header.id);
          if (dup && folder === SHARED_FOLDER) return;
          if (dup) {
            if (overlay) return;
            throw bardoError(
              "BAD_FILE",
              `${rel} and ${dup.path} both use the id ${entity.header.id}.`,
              undefined,
              rel,
            );
          }
          map.set(entity.header.id, entity);
        };
        const ordered = [...listed].sort(
          ([a], [b]) =>
            Number(a === SHARED_FOLDER) - Number(b === SHARED_FOLDER),
        );
        // one synchronous pass: an Effect per file costs more than the file system calls
        const pass = () => {
          for (const [folder, names] of ordered) {
            const reader =
              folder === SHARED_FOLDER ? sharedEntity : parseEntity;
            const all = new Set(names.map((n) => `${folder}/${n}`));
            if (overlay)
              for (const rel of overlay.keys())
                if (isEntityPath(rel) && rel.startsWith(`${folder}/`))
                  all.add(rel);
            for (const rel of overlay ? [...all].sort() : all) {
              paths.add(rel);
              if (!isSafePath(rel))
                throw bardoError("INTERNAL", `Unsafe path ${rel}.`);
              if (gone.has(rel)) {
                copies.push({
                  path: rel,
                  text: readEntityFileNow(rel) ?? "",
                });
                continue;
              }
              if (overlay?.has(rel)) {
                const text = overlay.get(rel) ?? null;
                if (text === null) continue;
                let e: Entity | null = null;
                try {
                  e = reader(rel, text);
                } catch {
                  e = null;
                }
                add(rel, folder, e);
                continue;
              }
              const stamp = onFile(rel, "read", () => stampOf(abs(rel)));
              const regular =
                stamp !== null && stamp !== "other" ? stamp : null;
              const entry = indexed.get(rel);
              if (entry?.stamp && regular && sameStamp(entry.stamp, regular)) {
                entries.set(rel, entry);
                if (opts.record && !seenEntities.has(rel))
                  seenEntities.set(rel, { hash: entry.hash, stamp: regular });
                add(
                  rel,
                  folder,
                  entry.header && indexedEntity(rel, entry.header),
                );
                continue;
              }
              let text: string | null;
              let entity: Entity | null;
              // the text is read after the stamp, from the disk, never from what an earlier
              // phase read: an entry pairs a stamp only with the text the file held then or later
              try {
                text = readEntityFileNow(rel);
                entity = text === null ? null : parsedEntity(rel, text, reader);
              } catch (e) {
                // tolerant (an overlay): a file Bardo cannot read or parse is no entity
                if (overlay) continue;
                const seen = texts.get(rel);
                if (passes(skip, rel, seen)) {
                  skipped.push({ path: rel, text: seen, error: e });
                  continue;
                }
                throw e;
              }
              if (text === null) {
                if (opts.record && !seenEntities.has(rel))
                  seenEntities.set(rel, { hash: null, stamp: null });
                continue;
              }
              const hash = sha256Hex(text);
              // an unsettled stamp stands for nothing: a write in the same clock tick keeps it
              const kept =
                regular && settled(regular, nowMs, settleMs) ? regular : null;
              if (opts.record && !seenEntities.has(rel))
                seenEntities.set(rel, { hash, stamp: kept });
              entries.set(rel, {
                path: rel,
                hash,
                stamp: kept,
                header: entity?.header ?? null,
              });
              add(rel, folder, entity);
            }
          }
        };
        pass();
        // a skipped file is passed over only while no other file has its id as its id or its stem
        for (const s of skipped) {
          const id = stemOf(s.path);
          if (
            map.has(id) ||
            [...paths].some(
              (p) => p !== s.path && !gone.has(p) && stemOf(p) === id,
            ) ||
            skipped.some((o) => o !== s && strictHeaderId(o.text) === id)
          )
            throw s.error;
        }
        // a file of factions/ that shares the id of another file is never a failure, and never
        // read: it is a GM-only copy, whose names and secrets a view still hides
        if (!overlay) {
          const mapped = new Set([...map.values()].map((e) => e.path));
          for (const rel of paths) {
            if (!rel.startsWith(`${SHARED_FOLDER}/`) || mapped.has(rel))
              continue;
            if (gone.has(rel)) continue;
            const text = readEntityFileNow(rel);
            if (text === null) continue;
            const held = map.get(strictHeaderId(text) ?? stemOf(rel));
            if (held !== undefined) copies.push({ path: rel, text });
          }
        }
        return { map, paths, entries, shards, skipped, copies };
      };
      const first = yield* Effect.result(
        Effect.try({ try: () => readAll(null), catch: internal }),
      );
      if (first._tag === "Success") return first.success;
      const skip = yield* pastUnreadableTest;
      if (skip === null) return yield* Effect.fail(first.failure);
      // a party view also reads past the GM-only files that share an id with the party's file;
      // a command that writes decides under the lock, where it refuses them
      const gone =
        pastCopies && !held && !opts.strict
          ? yield* copiesGone
          : new Set<string>();
      return yield* Effect.try({
        try: () => readAll(skip, gone),
        catch: internal,
      });
    });

  const entities = Effect.gen(function* () {
    if (loaded === null) loaded = yield* loadEntities({ record: true });
    return {
      map: loaded.map,
      paths: loaded.paths,
      skipped: loaded.skipped,
      copies: loaded.copies,
    };
  });

  /** Whether an entity file is still as the command saw it: by its stamp, else by its hash. */
  const unchangedEntity = (
    rel: string,
    seen: { readonly hash: Sha256 | null; readonly stamp: FileStamp | null },
  ) =>
    Effect.gen(function* () {
      const stamp = yield* stampAt(rel);
      if (
        seen.stamp !== null &&
        stamp !== null &&
        stamp !== "other" &&
        sameStamp(seen.stamp, stamp)
      )
        return true;
      const text = yield* readRaw(rel);
      return (text === null ? null : sha256Hex(text)) === seen.hash;
    });

  /** Whether `before`, a file's text on disk now, is what the command read or saw of it. */
  const sawAs = (rel: string, before: string | null) => {
    if (reads.has(rel)) return reads.get(rel) === before;
    const seen = seenEntities.get(rel);
    if (seen !== undefined)
      return (before === null ? null : sha256Hex(before)) === seen.hash;
    return before === null;
  };

  const entity = (id: string) =>
    Effect.gen(function* () {
      if (!isValidId(id)) return null;
      for (const folder of ENTITY_FOLDERS) {
        // factions/ is read with the rest, which keep an id it shares (SHARED_FOLDER)
        if (folder === SHARED_FOLDER) continue;
        const rel = `${folder}/${id}.md`;
        const found = yield* Effect.gen(function* () {
          const text = yield* read(rel);
          if (text === null) return null;
          // A case-insensitive file system opens npcs/Hollis.md as npcs/hollis.md. That file is
          // not named after the id: the scan below finds it by its own name, as everywhere else.
          if (!(yield* listRaw(folder)).includes(`${id}.md`)) return null;
          return yield* Effect.try({
            try: () => parseEntity(rel, text),
            catch: internal,
          });
        }).pipe(
          Effect.catchIf(
            (e) => e.code === "BAD_FILE",
            (e) =>
              Effect.flatMap(pastUnreadableTest, (skip) => {
                const seen = reads.get(rel);
                return passes(skip, rel, seen)
                  ? Effect.succeed(null)
                  : Effect.fail(e);
              }),
          ),
        );
        if (found && found.header.id === id) return found;
      }
      return (yield* entities).map.get(id) ?? null;
    });

  const knowledge = (holder: string) =>
    Effect.gen(function* () {
      const path = knowledgePath(holder);
      let first: string | null = null;
      const parts: (readonly Claim[])[] = [];
      for (let part = 1; ; part++) {
        const rel = knowledgePath(holder, part);
        const text = yield* read(rel);
        if (text === null) break;
        const k = parsedKnowledge(abs(rel), text);
        if (!k.ok)
          return yield* bardoError(
            "BAD_FILE",
            `${rel} does not parse (${k.issues.join(", ")}).`,
            "Run bardo check.",
            rel,
          );
        first ??= text;
        parts.push(k.claims);
      }
      const [only = []] = parts;
      return {
        path,
        holder,
        text: first,
        claims: parts.length > 1 ? sortClaims(parts.flat()) : only,
      } satisfies Knowledge;
    });

  /**
   * A log or the state read outside the lock is what the command may go on to decide from, so it
   * counts among the command's reads: the commit refuses STALE when the file moved since (#196).
   * Reads under the lock are the commit's own, and so are the setup gate's and a probe's: the
   * commit gates again, and decides again, under the lock.
   */
  let held = false;
  let probing = false;
  const watch = (rel: string, text: string | null) => {
    if (!held && !probing && !reads.has(rel)) reads.set(rel, text);
  };
  const unwatched = <A, E, R>(body: Effect.Effect<A, E, R>) =>
    Effect.suspend(() => {
      probing = true;
      return body;
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          probing = false;
        }),
      ),
    );
  const eventLog = Effect.gen(function* () {
    const raw = yield* readRaw(EVENTS);
    watch(EVENTS, raw);
    return parsedLog(abs(EVENTS), raw ?? "", parseEventLine);
  });
  const logs = Effect.gen(function* () {
    const events = yield* eventLog;
    const raw = yield* readRaw(DICE);
    watch(DICE, raw);
    const d = raw ?? "";
    return { events, dice: parsedLog(abs(DICE), d, parseDiceLine) };
  });

  /**
   * What the setup gate decides from: the phase from the event log (never from the file alone),
   * the session-zero text and the party.
   */
  const setupWorld = unwatched(
    Effect.gen(function* () {
      const sessionZeroText = yield* readRaw(SESSION_ZERO_PATH);
      const events = (yield* eventLog).lines;
      const cfg = yield* Effect.result(config);
      const st = yield* Effect.result(state);
      const logPhase = setupPhase(events, sessionZeroText);
      const mirror = st._tag === "Success" ? mirroredPhase(st.success) : null;
      return {
        phase: gatePhase(logPhase, mirror),
        logPhase,
        mirror,
        events,
        revision: st._tag === "Success" ? st.success.revision : 0,
        sessionZeroText,
        party: cfg._tag === "Success" ? cfg.success.party : [],
      } satisfies GateWorld & Record<string, unknown>;
    }),
  );

  const state = Effect.gen(function* () {
    const text = yield* readRaw(STATE);
    watch(STATE, text);
    if (text === null) {
      // a missing state is a new campaign's only while the log holds no event: with events in
      // it, starting over would reset the clock, clocks, stock and rumours without a word (#73).
      // A pending journal restores the state itself; an unreadable log is reported where the
      // log is read (lens-modes.test); a torn line alone is no event.
      const quiet = Effect.orElseSucceed(() => null);
      const log = yield* readRaw(EVENTS).pipe(quiet);
      const pending = yield* readRaw(JOURNAL).pipe(quiet);
      if (
        pending === null &&
        log?.split("\n").some((l) => parseEventLine(l) !== null)
      )
        return yield* bardoError(
          "BAD_CAMPAIGN",
          ".bardo/state.json is missing, but the event log holds events: Bardo will not start the game state over.",
          "Put .bardo/state.json back from a backup or version control (git). Bardo cannot rebuild it: the undo images keep only a hash of the state each event left.",
        );
      const fresh: State = { bardo: 1, revision: 0, clock: 0 };
      return fresh;
    }
    const s = parseState(text);
    if (s === null)
      return yield* bardoError(
        "BAD_CAMPAIGN",
        ".bardo/state.json cannot be read.",
      );
    // events happened but their log is gone: a command would start the log over, and session
    // zero, the clocks and undo would read it as a new campaign (#74). A pending journal
    // writes the log itself. A log that cannot be read is neither gone nor empty: its own
    // BAD_FILE is reported where the log is read (#125).
    if (s.revision > 0) {
      const quiet = Effect.orElseSucceed(() => "");
      const read = yield* Effect.result(readRaw(EVENTS));
      const pending = yield* readRaw(JOURNAL).pipe(quiet);
      const log = read._tag === "Success" ? read.success : undefined;
      // missing, or emptied: no line of it is an event (PR #87 review)
      const none =
        log === null ||
        (log !== undefined &&
          !log.split("\n").some((l) => parseEventLine(l) !== null));
      if (none && pending === null)
        return yield* bardoError(
          "BAD_CAMPAIGN",
          `.bardo/events.jsonl ${log === null ? "is missing" : "holds no events"}, but .bardo/state.json says ${s.revision === 1 ? "1 event" : `${s.revision} events`} happened: Bardo will not start the log over.`,
          "Put .bardo/events.jsonl back from a copy or version control.",
        );
    }
    return s;
  });

  const undoBlob = (seq: number) =>
    Effect.gen(function* () {
      const text = yield* readRaw(undoBlobPath(seq));
      return text === null ? null : parseUndoBlob(text);
    });
  // the refusal is the strict one for the reply too: nothing is read past after it
  const refusedCopies = () =>
    Effect.sync(() => {
      pastCopies = false;
      loaded = null;
    });

  /** Taking the lock or leaving it starts a new phase. */
  const holding = (on: boolean) => {
    held = on;
    forgetAll();
  };

  return {
    root,
    now,
    fault,
    abs,
    reads,
    listings,
    texts,
    campaignRoot,
    forget,
    forgetAll,
    holding,
    refusedCopies,
    readsPastCopies: () => pastCopies,
    readRaw,
    onDisk,
    read,
    listRaw,
    listMarkdown,
    config,
    parseEntity,
    sharedEntity,
    seenEntities,
    logCap,
    loadEntities,
    entities,
    unchangedEntity,
    sawAs,
    entity,
    knowledge,
    unwatched,
    eventLog,
    logs,
    setupWorld,
    state,
    undoBlob,
    pastUnreadableBy: (test: Effect.Effect<PastTest>, copies = false) => {
      pastUnreadable = test;
      pastCopies = copies;
    },
  };
};
