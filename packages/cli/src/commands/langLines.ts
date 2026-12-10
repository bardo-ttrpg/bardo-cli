import { languageSeed, tonguesOf } from "@bardo/core";
import { Effect } from "effect";
import { Flag } from "effect/cli";
import { requireModule } from "./shared.ts";
import { loadWorld } from "./worldLines.ts";
/** The languages of this campaign's world, and the seed their words grow from. */
export const worldTongues = (store: Parameters<typeof requireModule>[0]) =>
  Effect.gen(function* () {
    const config = yield* store.config;
    const w = yield* loadWorld(store, store.readRaw, { history: false });
    return {
      pack: w.world.pack,
      seed: languageSeed(config),
      warnings: w.warnings,
    };
  });

/** `--in <language>` on speech: record and tell. */
export const inFlag = Flag.String("in").pipe(
  Flag.withDescription(
    "The language it is said in (languages module): only those who speak it follow it",
  ),
  Flag.optional,
);

/** The world's languages when `--in` names one (the languages module must be on), else null. */
export const tonguesFor = (
  store: Parameters<typeof requireModule>[0],
  language: string | null,
) =>
  Effect.gen(function* () {
    if (language === null) return null;
    yield* requireModule(store, "languages");
    return tonguesOf((yield* worldTongues(store)).pack);
  });
