import {
  type CampaignConfig,
  type Claim,
  defaultConfig,
  droppedProtections,
  ENTITY_FOLDERS,
  isRefusal,
  type Lens,
  type LensSource,
  lensFor,
  lensViewers,
  retiredOf,
  skippedProtections,
  splitPartyFiles,
  tolerantEntities,
  type ViewSpec,
  viewClaims,
  viewLabel,
} from "@bardo/core";
import { Effect } from "effect";
import { type BardoError, bardoError, fromRefusal } from "./errors.ts";
import type { Store } from "./store.ts";

const PARTY: ViewSpec = { kind: "party" };

export type LensMode = "fail-closed" | "tolerant" | "optional";

export interface Viewing extends LensSource {
  readonly lens: Lens;
}

/**
 * How much of the campaign a lens reads. A GM lens may stop early: `config` reads bardo.json only,
 * `entities` adds the entity files, `log` adds the event log (the retired names). Any other view
 * reads everything, as `log` does.
 */
type GmReads = "config" | "entities" | "log";

export interface LensOptions {
  readonly gm?: GmReads;
}

const readSource = (store: Store, spec: ViewSpec, options: LensOptions) =>
  Effect.gen(function* () {
    const reads: GmReads =
      spec.kind === "gm" ? (options.gm ?? "entities") : "log";
    const config = yield* store.config;
    if (reads === "config")
      return {
        config,
        entities: new Map(),
        claims: [],
        retired: [],
      } satisfies LensSource;
    const { map, skipped, copies } = yield* store.entities;
    const retired = [
      ...skippedProtections(skipped),
      ...droppedProtections(copies, map),
      ...(reads === "entities"
        ? []
        : retiredOf((yield* store.peekLogs).events.lines)),
    ];
    const known = new Map<string, readonly Claim[]>();
    for (const id of lensViewers(spec, config, map))
      known.set(id, (yield* store.knowledge(id)).claims);
    const claims = viewClaims(spec, config, map, (id) => known.get(id) ?? []);
    if (viewLabel(spec) !== "gm")
      return { config, entities: map, claims, retired } satisfies LensSource;
    // what the party calls each entity (Lens.partyName): knowledge it cannot read counts as
    // none, so the GM's view names more by their shown-as, never fewer
    for (const id of lensViewers(PARTY, config, map))
      if (!known.has(id)) {
        const k = yield* Effect.result(store.knowledge(id));
        known.set(id, k._tag === "Success" ? k.success.claims : []);
      }
    const partyClaims = viewClaims(
      PARTY,
      config,
      map,
      (id) => known.get(id) ?? [],
    );
    return {
      config,
      entities: map,
      claims,
      retired,
      partyClaims,
    } satisfies LensSource;
  });

const tolerantSource = (store: Store, spec: ViewSpec) =>
  Effect.gen(function* () {
    const read = yield* Effect.result(store.config);
    const config: CampaignConfig =
      read._tag === "Success"
        ? read.success
        : { ...defaultConfig(""), party: [] };
    // A folder or log the store refuses (a link out of the campaign, a log over its ceiling)
    // is read as empty; check then reports only that refusal to the party (commands/check.ts).
    const refusedAsEmpty = <A>(e: Effect.Effect<A, BardoError>, empty: A) =>
      Effect.catchIf(
        e,
        (x) => x.code === "BAD_FILE",
        () => Effect.succeed(empty),
      );
    const files: { path: string; text: string }[] = [];
    for (const folder of ENTITY_FOLDERS)
      for (const name of yield* refusedAsEmpty(
        store.listMarkdown(folder),
        [],
      )) {
        const path = `${folder}/${name}`;
        const text = yield* Effect.orElseSucceed(store.read(path), () => null);
        if (text !== null) files.push({ path, text });
      }
    // files that share an id are the party's one entity: the others are GM-only, and leave no
    // trace but what they hide (splitPartyFiles)
    const { kept, dropped } = splitPartyFiles(files, config.party);
    const { entities, duplicates, recovered } = tolerantEntities(kept);
    const logged = yield* refusedAsEmpty(
      Effect.map(store.peekLogs, (l) => l.events.lines),
      [],
    );
    const retired = [
      ...retiredOf(logged),
      ...duplicates,
      ...recovered,
      ...droppedProtections(dropped, entities),
    ];
    const known = new Map<string, readonly Claim[]>();
    for (const id of lensViewers(spec, config, entities)) {
      const k = yield* Effect.result(store.knowledge(id));
      if (k._tag === "Success") known.set(id, k.success.claims);
    }
    const claims = viewClaims(
      spec,
      config,
      entities,
      (id) => known.get(id) ?? [],
    );
    return { config, entities, claims, retired } satisfies LensSource;
  });

const built = (spec: ViewSpec, source: LensSource) =>
  Effect.gen(function* () {
    const lens = lensFor(spec, source);
    if (isRefusal(lens)) return yield* fromRefusal(lens);
    return { ...source, lens } satisfies Viewing;
  });

/** A token for what `lensSource` read. Only `lensSource` makes one, and `lensOf` takes it back. */
export class LensRead {
  // biome-ignore lint/correctness/noUnusedPrivateClassMembers: a private field makes the class nominal, so no other object has this type
  readonly #token = true;
  static made(): LensRead {
    const read = new LensRead();
    Object.freeze(read);
    return read;
  }
}
const reads = new WeakMap<LensRead, { spec: ViewSpec; source: LensSource }>();

export const lensSource = (
  store: Store,
  spec: ViewSpec,
  options: LensOptions = {},
) =>
  Effect.map(readSource(store, spec, options), (source) => {
    const read = LensRead.made();
    reads.set(read, { spec, source });
    return read;
  });

export const lensOf = (read: LensRead) =>
  Effect.gen(function* () {
    const r = reads.get(read);
    if (r === undefined)
      return yield* bardoError(
        "INTERNAL",
        "A lens was asked for from a read that lensSource did not make.",
      );
    return yield* built(r.spec, r.source);
  });

export function viewLens(
  store: Store,
  spec: ViewSpec,
  mode: "optional",
  options?: LensOptions,
): Effect.Effect<Viewing | null>;
export function viewLens(
  store: Store,
  spec: ViewSpec,
  mode: "fail-closed",
  options?: LensOptions,
): Effect.Effect<Viewing, BardoError>;
export function viewLens(
  store: Store,
  spec: ViewSpec,
  mode: "fail-closed" | "tolerant",
): Effect.Effect<Viewing, BardoError>;
export function viewLens(
  store: Store,
  spec: ViewSpec,
  mode: LensMode,
  options: LensOptions = {},
): Effect.Effect<Viewing | null, BardoError> {
  if (mode === "tolerant")
    return Effect.flatMap(tolerantSource(store, spec), (s) => built(spec, s));
  const strict = Effect.flatMap(readSource(store, spec, options), (s) =>
    built(spec, s),
  );
  return mode === "optional"
    ? Effect.orElseSucceed(strict, () => null)
    : strict;
}

/**
 * The party's lens as check reads it: the strict one, or, when a file the store refuses or that
 * does not read makes that fail, the tolerant one, which reads such a file as absent. check's
 * party report must not depend on whether a file it cannot show is sound.
 */
export const checkPartyLens = (store: Store) =>
  Effect.gen(function* () {
    const strict = yield* viewLens(store, { kind: "party" }, "optional");
    if (strict !== null) return strict;
    return yield* Effect.orElseSucceed(
      viewLens(store, { kind: "party" }, "tolerant"),
      () => null,
    );
  });
