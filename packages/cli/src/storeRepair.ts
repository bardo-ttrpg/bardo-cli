import { readFileSync } from "node:fs";
import {
  hasLine,
  type LogRepair,
  logRepair,
  parseDiceLine,
  parseEventLine,
} from "@bardo/core";
import { Effect, type FileSystem } from "effect";
import { type BardoError, bardoError } from "./errors.ts";
import type { Journal } from "./journal.ts";
import type { lockOf } from "./lock.ts";
import { cutFrom, DICE, EVENTS, fileFailure, tornTail } from "./storeBase.ts";
import type { Files } from "./storeFiles.ts";
import { parsedLog, type Reader } from "./storeRead.ts";

/** One log line the repair set aside: the damaged bytes are kept in `archive`. */
export interface RepairedLog {
  readonly path: string;
  readonly line: number;
  readonly archive: string;
}

export type Repair = ReturnType<typeof repairOf>;

/** Damaged logs and left-over lock guards: finding them, refusing on them, repairing them. */
export const repairOf = (deps: {
  readonly reader: Reader;
  readonly files: Files;
  readonly fs: FileSystem.FileSystem;
  readonly own: (token: string) => Effect.Effect<void, BardoError>;
  readonly takeover: ReturnType<typeof lockOf>["takeover"];
  readonly withLock: <A, E, R>(
    body: (token: string) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | BardoError, R>;
}) => {
  const { reader, files, fs, own, takeover, withLock } = deps;
  const { abs, now, readRaw } = reader;
  const { writeAtomic, remove } = files;
  const utf8 = new TextDecoder();
  const utf8Text = (b: Buffer) => utf8.decode(b);
  const LOGS: readonly {
    readonly path: string;
    readonly parse: (line: string) => unknown;
  }[] = [
    { path: EVENTS, parse: parseEventLine },
    { path: DICE, parse: parseDiceLine },
  ];
  /**
   * The logs holding a line that does not parse, judged on their bytes: a repair cuts them by
   * byte offset, so invalid UTF-8 elsewhere, or a cut inside a character, is kept as it was (#73).
   */
  const logDamage = Effect.gen(function* () {
    const out: {
      path: string;
      text: string;
      bytes: Buffer;
      starts: number[];
      repair: LogRepair;
    }[] = [];
    for (const l of LOGS) {
      const seen = (yield* readRaw(l.path)) ?? "";
      if (!parsedLog(abs(l.path), seen, l.parse).bad.length) continue;
      const bytes = yield* Effect.try({
        try: () => readFileSync(abs(l.path)),
        catch: (e) => fileFailure(l.path, "read", e),
      });
      const text = utf8Text(bytes);
      const starts = [0];
      for (
        let at = bytes.indexOf(0x0a);
        at !== -1;
        at = bytes.indexOf(0x0a, at + 1)
      )
        starts.push(at + 1);
      const lineOf = (n: number) =>
        bytes.subarray(starts[n - 1], (starts[n] ?? bytes.length + 1) - 1);
      const repair = logRepair(text, l.parse, (n) =>
        cutFrom(lineOf(n + 1), lineOf(n)),
      );
      if (repair) out.push({ path: l.path, text, bytes, starts, repair });
    }
    return out;
  });
  /**
   * Refuses to write while a log holds a line that does not parse: a line appended after it
   * would bury it, and check --fix repairs only a torn last line (#73). The one exception is a
   * torn last line, the log's only damage, that begins the first line of the pending journal
   * the log does not hold yet: that line, which recovery puts back whole (appendNew).
   */
  const logsSound = (j: Journal | null) =>
    Effect.gen(function* () {
      for (const d of yield* logDamage) {
        if (j !== null && d.repair.ok) {
          const next = (d.path === EVENTS ? [j.event] : j.dice).find(
            (l) => !hasLine(d.text, l),
          );
          if (next !== undefined && cutFrom(next, tornTail(d.bytes))) continue;
        }
        return yield* bardoError(
          "BAD_CAMPAIGN",
          d.repair.ok
            ? `${d.path} ends with a torn line (line ${d.repair.line}): a command stopped while writing it. Nothing was changed.`
            : `${d.path} line ${d.repair.line} does not parse, and lines added after it would bury it. Nothing was changed.`,
          d.repair.ok
            ? "Run bardo check --fix to repair it, then run the command again."
            : "Fix or remove that line by hand (keep a copy), then run bardo check.",
        );
      }
    });
  const repairLogs = (token: string) =>
    Effect.gen(function* () {
      const damage = yield* logDamage;
      for (const d of damage)
        if (!d.repair.ok)
          return yield* bardoError(
            "CANNOT_REPAIR",
            `${d.path} line ${d.repair.line}: ${d.repair.reason}. Nothing was changed.`,
            "Fix or remove that line by hand (keep a copy), then run bardo check.",
          );
      const stamp = now().toISOString().replace(/[:.]/g, "-");
      const done: RepairedLog[] = [];
      for (const d of damage) {
        if (!d.repair.ok) continue;
        const name = d.path.slice(".bardo/".length);
        let archive = `.bardo/damaged/${stamp}-${name}`;
        for (let n = 2; (yield* readRaw(archive)) !== null; n++)
          archive = `.bardo/damaged/${stamp}-${n}-${name}`;
        const from = d.starts[d.repair.line - 1];
        const to = d.starts[d.repair.line - 1 + d.repair.lines];
        yield* own(token);
        yield* writeAtomic(archive, d.bytes.subarray(from, to));
        yield* own(token);
        yield* writeAtomic(
          d.path,
          Buffer.concat([
            d.bytes.subarray(0, from),
            d.bytes.subarray(to ?? d.bytes.length),
          ]),
        );
        done.push({ path: d.path, line: d.repair.line, archive });
      }
      return done;
    });

  const clearGuards = Effect.gen(function* () {
    const names = (yield* fs
      .readDirectory(abs(".bardo"))
      .pipe(Effect.orElseSucceed((): string[] => [])))
      .filter((n) => /^lock\.steal-[0-9a-f]{16}$/.test(n))
      .sort();
    if (!names.length) return [];
    return yield* withLock((token) =>
      Effect.gen(function* () {
        const done: string[] = [];
        for (const n of names) {
          const rel = `.bardo/${n}`;
          const text = yield* readRaw(rel);
          if (text === null || (yield* takeover(text, rel)) === null) continue;
          yield* own(token);
          if ((yield* readRaw(rel)) !== text) continue;
          yield* remove(rel);
          done.push(rel);
        }
        return done;
      }),
    );
  });

  return { logDamage, logsSound, repairLogs, clearGuards };
};
