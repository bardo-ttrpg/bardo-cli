/** Guide sync closures moved from store.ts for issue #59, byte for byte. */
import {
  contentOf,
  decideGuide,
  eventSpecOf,
  GUIDE_PATH,
  guideBackupPath,
  guideEdited,
  guideGap,
  modulesOn,
  NOTES_HEADING,
  type Plan,
  parseConfig,
  type Warning,
} from "@bardo/core";
import { Effect } from "effect";
import type { BardoError } from "./errors.ts";
import { guideBody } from "./templates/guide.ts";

/** AGENTS.md written again: where the hand-edited file it replaced is kept, and whether there were notes. */
export interface GuideWritten {
  readonly kept: string | null;
  readonly notesKept: boolean;
}

export const guideSyncOf = (deps: {
  readonly readRaw: (rel: string) => Effect.Effect<string | null, BardoError>;
  readonly own: (token: string) => Effect.Effect<void, BardoError>;
  readonly writeAtomic: (
    rel: string,
    content: string | Uint8Array,
  ) => Effect.Effect<void, BardoError>;
}) => {
  const { readRaw, own, writeAtomic } = deps;

  /** What Bardo would do with AGENTS.md for the campaign `configText` describes (core's decideGuide). */
  const guidePlan = (
    configText: string | null,
    opts: { readonly force: boolean; readonly always: boolean },
  ) =>
    Effect.gen(function* () {
      const c = parseConfig(configText ?? "");
      if (!c.ok) return null;
      const on = modulesOn(c.config);
      const text = yield* readRaw(GUIDE_PATH);
      const body = guideBody(c.config.name, on);
      return {
        on,
        text,
        body,
        plan: decideGuide({ text, on, body, ...opts }),
      };
    });

  /**
   * A command that switches modules (EventSpec.guide "switch") refuses, before it writes
   * anything, while AGENTS.md has hand edits that would leave the guide out of step; --force
   * writes the guide over them after the event, keeping a copy.
   */
  const guideBlocks = (p: Plan<unknown>) =>
    Effect.gen(function* () {
      if (eventSpecOf(p)?.guide !== "switch" || p.data.force === true)
        return null;
      const w = p.changes.find((c) => c.path === "bardo.json");
      if (w === undefined) return null;
      // a guide Bardo cannot read blocks nothing: writing it after the event warns instead
      const g = yield* guidePlan(contentOf(w), {
        force: false,
        always: false,
      }).pipe(Effect.orElseSucceed(() => null));
      return g?.plan.kind === "edited"
        ? guideEdited(
            `switch modules and leave it describing ${g.on.length ? "other modules" : "modules that are off"}`,
          )
        : null;
    });

  /**
   * Writes AGENTS.md again after event `seq`, under the same lock and only while it is held. It
   * is never one of an event's files, so a forged journal or undo image cannot write it. The
   * event is committed by then, so a guide Bardo cannot read or write is a warning that says so.
   */
  const syncGuide = (opts: {
    readonly always: boolean;
    readonly force: boolean;
    readonly seq: number;
    readonly token: string;
  }): Effect.Effect<Warning | GuideWritten | null> =>
    Effect.gen(function* () {
      const r = yield* Effect.result(
        Effect.gen(function* (): Effect.fn.Return<
          Warning | GuideWritten | null,
          BardoError
        > {
          const g = yield* guidePlan(yield* readRaw("bardo.json"), opts);
          if (g === null || g.plan.kind === "same") return null;
          if (g.plan.kind === "edited")
            return {
              code: "GUIDE_EDITED",
              message: `${GUIDE_PATH} has hand edits outside ${NOTES_HEADING}, so Bardo left it as it is, and ${guideGap(g.text ?? "", g.on, g.body)}. Move your text under ${NOTES_HEADING} and run bardo guide --write, or run bardo guide --write --force, which keeps ${NOTES_HEADING} and saves a copy of the old file in .bardo/.`,
              path: GUIDE_PATH,
            } satisfies Warning;
          const kept =
            g.plan.backup && g.text !== null ? guideBackupPath(opts.seq) : null;
          if (kept !== null && g.text !== null) {
            yield* own(opts.token);
            yield* writeAtomic(kept, g.text);
          }
          yield* own(opts.token);
          yield* writeAtomic(GUIDE_PATH, g.plan.text);
          return { kept, notesKept: g.plan.notesKept } satisfies GuideWritten;
        }),
      );
      return r._tag === "Success"
        ? r.success
        : ({
            code: "GUIDE_NOT_WRITTEN",
            message: `Event ${opts.seq} is saved, but Bardo could not write ${GUIDE_PATH} again (${r.failure.code}: ${r.failure.message}), so it may not describe the modules that are on. Fix the file, then run bardo check --fix or bardo guide --write.`,
            path: GUIDE_PATH,
          } satisfies Warning);
    });

  return { guidePlan, guideBlocks, syncGuide };
};
