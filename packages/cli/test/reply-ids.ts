// A guard every parsed reply passes through (helpers.ts): a player view prints a roll or event by
// the number its view gives it (printedRoll, printedNumber), never by the campaign's own, and
// boundary.ts rewrites an id only at the paths on its lists. Nothing else checks that list, so
// this does, from the campaign's own logs and the same view numbering, not from those lists.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { printedNumber, printedRoll, sightLogOf } from "@bardo/core";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { viewLens } from "../src/lens.ts";
import { openStore } from "../src/store.ts";

const TOKENS = /(?<![\w-])(?:r-\d+(?:-\d+|-w\d+)?|ev-\d+)(?![\w-])/g;

/** What a player view of one campaign numbers: the ids the campaign made, and what it prints for each. */
export interface Numbering {
  readonly real: ReadonlySet<string>;
  readonly shown: (id: string) => string;
  /** Everything the view can print for an id: a printed id that is also a real one is no sign of a raw one. */
  readonly image: ReadonlySet<string>;
}

/**
 * The ids of `reply` (by path: `data.rolls[0].id`, `text`) that are one the campaign made and that
 * its view would print as another number, yet stand as the campaign's own. A string a person typed
 * (an entity `r-7`) is no id of the campaign's unless the campaign made that id; and an id the
 * view prints for another one (r-2 for r-3) cannot be told from a raw one, so it passes.
 */
export const ownIds = (
  reply: unknown,
  n: Numbering,
  path = "reply",
): string[] => {
  if (typeof reply === "string")
    return (reply.match(TOKENS) ?? [])
      .filter((m) => n.real.has(m) && n.shown(m) !== m && !n.image.has(m))
      .map((m) => `${path}: ${m} (the view prints ${n.shown(m)})`);
  if (Array.isArray(reply))
    return reply.flatMap((x, i) => ownIds(x, n, `${path}[${i}]`));
  if (typeof reply !== "object" || reply === null) return [];
  return Object.entries(reply).flatMap(([k, v]) =>
    ownIds(v, n, `${path}.${k}`),
  );
};

/** Whether the reply holds an id-shaped token and the campaign has a log (a cheap look before the view is built). */
const mentions = (dir: string, text: string) =>
  text.match(TOKENS) !== null &&
  (existsSync(join(dir, ".bardo/events.jsonl")) ||
    existsSync(join(dir, ".bardo/dice.jsonl")));

const numberingOf = (dir: string, as: string | undefined) =>
  Effect.gen(function* () {
    const store = yield* openStore(dir);
    const built =
      as === undefined
        ? yield* viewLens(store, { kind: "party" }, "tolerant")
        : yield* viewLens(store, { kind: "character", id: as }, "optional");
    if (built === null) return null;
    const logs = yield* store.peekLogs;
    const log = sightLogOf(built.lens, {
      events: logs.events.lines,
      dice: logs.dice.lines,
      claims: built.claims,
    });
    const view = as === undefined ? "party" : "character";
    const num = printedNumber(log, view);
    const roll = printedRoll(log, view);
    const rolls = new Set<string>([
      ...logs.dice.lines.map((d) => d.id),
      ...log.flatMap((s) => [
        ...s.sight.rolls,
        ...(s.sight.keys ?? []).map((k) => k.id),
        ...(s.sight.dice ?? []).map((d) => d.id),
      ]),
    ]);
    const events = logs.events.lines.map((e) => e.seq);
    // an id the campaign made, unless a person gave an entity that id (`add thing --id r-3`): a
    // lookalike is the person's, wherever it stands
    const typed = new Set(built.entities.keys());
    const real = new Set(
      [...rolls, ...events.map((s) => `ev-${s}`)].filter(
        (id) => !typed.has(id),
      ),
    );
    const shown = (id: string) =>
      id.startsWith("ev-") ? `ev-${num(Number(id.slice(3)))}` : roll(id);
    const image = new Set([...real].map(shown));
    return { real, shown, image } satisfies Numbering as Numbering | null;
  }).pipe(Effect.provide(NodeServices.layer));

/** How the reply was asked for: a GM's reply is the campaign's own on purpose. */
export const viewOf = (args: readonly string[]) => {
  if (args.some((a) => /^--gm(-reply)?(=true)?$/.test(a))) return null;
  const value = (flag: string) => {
    const at = args.findIndex((a) => a === flag || a.startsWith(`${flag}=`));
    if (at < 0) return undefined;
    return args[at] === flag ? args[at + 1] : args[at]?.slice(flag.length + 1);
  };
  // --for names a character only in brief (elsewhere it is a duration)
  return {
    as: value("--as") ?? (args.includes("brief") ? value("--for") : undefined),
  };
};

let off = 0;
/** Runs `f` with the guard off (a test that counts the files a command reads must not have the guard read any). */
export const guardOff = async <A>(f: () => Promise<A>): Promise<A> => {
  off += 1;
  try {
    return await f();
  } finally {
    off -= 1;
  }
};

export interface Replied {
  readonly stdout: string;
  readonly stderr: string;
  readonly json: unknown;
}

const failing = (found: string[], args: readonly string[]) =>
  new Error(
    `A player view printed the campaign's own number (bardo ${args.join(" ")}):\n${found.join("\n")}`,
  );

const WORKER = fileURLToPath(new URL("./reply-ids-worker.ts", import.meta.url));

/** The guard, for a reply already in hand (an in-process run, or a process that has finished). */
export const checkReplyIds = async (
  dir: string,
  args: readonly string[],
  ran: Replied,
): Promise<void> => {
  const view = viewOf(args);
  if (off > 0 || view === null || !existsSync(join(dir, "bardo.json"))) return;
  const all = ran.stdout + ran.stderr;
  if (!mentions(dir, all)) return;
  const numbering = await Effect.runPromise(
    Effect.result(numberingOf(dir, view.as)),
  );
  if (numbering._tag === "Failure" || numbering.success === null) return;
  const found = ownIds(
    ran.json ?? { stdout: ran.stdout, stderr: ran.stderr },
    numbering.success,
    ran.json === null ? "stdout" : "json",
  );
  if (found.length > 0) throw failing(found, args);
};

/** The same for a reply a synchronous helper has in hand: the numbering is built in a process of its own. */
export const checkReplyIdsSync = (
  dir: string,
  args: readonly string[],
  ran: Replied,
  run: (
    command: string,
    args: readonly string[],
    options: { input: string; maxBuffer: number },
  ) => { status: number | null; stdout: string },
): void => {
  const view = viewOf(args);
  if (off > 0 || view === null || !existsSync(join(dir, "bardo.json"))) return;
  if (!mentions(dir, ran.stdout + ran.stderr)) return;
  const r = run(process.execPath, [WORKER, dir, view.as ?? ""], {
    input: JSON.stringify(ran),
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status === 3) throw failing(r.stdout.trim().split("\n"), args);
  if (r.status !== 0)
    throw new Error(`the reply id guard's worker failed (status ${r.status})`);
};

export { numberingOf };
