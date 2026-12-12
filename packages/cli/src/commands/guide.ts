import {
  decideGuide,
  GUIDE_PATH,
  guideBackupPath,
  guideEdited,
  MODULE_IDS,
  modulesOn,
  NOTES_HEADING,
  plan,
} from "@bardo/core";
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { bardoError } from "../errors.ts";
import { erased, type Success } from "../output.ts";
import {
  agentsGuide,
  claudeGuide,
  errorRow,
  guideAll,
  guideBody,
  guideTopic,
  POINTER_FILES,
  readGuideFile,
  TOPICS,
  withoutHardRules,
} from "../templates/guide.ts";
import { bardo, explicitCampaign, open, run } from "./shared.ts";

/**
 * What `bardo guide` shows: the modules it covers, the topic (null for the core) and the text.
 * Compound keys only.
 */
interface GuideShown {
  readonly modulesOn: readonly string[];
  readonly guideTopic: string | null;
  readonly guideText: string;
}

/** `bardo guide --write`: the event that asks the store to write AGENTS.md again. */
interface GuideWritten {
  readonly modulesOn: readonly string[];
  readonly guideForced: boolean;
  readonly guideKept: string | null;
  /** Whether there were notes under ## Your notes to carry over. */
  readonly notesKept: boolean;
  /** Whether CLAUDE.md was missing and is written now. */
  readonly claudeWritten: boolean;
  /** Whether GEMINI.md was missing and is written now (a campaign made before it existed). */
  readonly geminiWritten: boolean;
}

/**
 * `bardo guide [<topic>] [--all]`: the campaign's guide, one topic of it, or the core and every
 * topic; `bardo guide errors <CODE>` one error code's line; `--without-hard-rules` the core
 * without its hard rules, for an agent that holds them already. Outside a campaign (none named, none found) it reads as one with every module on, so
 * the bardo-gm skill can send an agent to a topic before there is a campaign.
 */
const show = (
  topic: string | null,
  code: string | null,
  all: boolean,
  skipHardRules: boolean,
) =>
  run(
    Effect.gen(function* () {
      if (topic !== null && !TOPICS.includes(topic))
        return yield* bardoError(
          "USAGE",
          `No guide topic “${topic}”.`,
          `Topics: ${TOPICS.join(", ")} (bardo guide lists them at the end).`,
        );
      const row = code === null ? null : errorRow(code);
      if (code !== null && row === null)
        return yield* bardoError(
          "USAGE",
          `No error code “${code}”.`,
          "bardo guide errors lists every code.",
        );
      const named = explicitCampaign((yield* bardo).campaign) !== null;
      const store = yield* Effect.catchIf(
        open,
        (e) => !named && e.code === "NO_CAMPAIGN",
        () => Effect.succeed(null),
      );
      const config = store === null ? null : yield* store.config;
      const on = config === null ? MODULE_IDS : modulesOn(config);
      const name = config?.name ?? "Campaign";
      const text = store === null ? null : yield* store.readRaw(GUIDE_PATH);
      const data: GuideShown = {
        modulesOn: on,
        guideTopic: topic,
        guideText:
          row ??
          (topic !== null
            ? (guideTopic(topic, on) as string)
            : all
              ? guideAll(name, on)
              : (skipHardRules ? withoutHardRules : (t: string) => t)(
                  agentsGuide(
                    name,
                    on,
                    text === null ? "" : readGuideFile(text).notes,
                  ),
                )),
      };
      return {
        command: "guide",
        revision: store === null ? 0 : (yield* store.state).revision,
        warnings: [],
        ...erased(data, (d) => d.guideText.trimEnd()),
      } satisfies Success;
    }),
  );

const write = (force: boolean) =>
  run(
    Effect.gen(function* () {
      const store = yield* open;
      const r = yield* store.commit((ctx) =>
        Effect.gen(function* () {
          const config = yield* store.config;
          const on = modulesOn(config);
          const text = yield* store.readRaw(GUIDE_PATH);
          const g = decideGuide({
            text,
            on,
            body: guideBody(config.name, on),
            force,
            always: true,
          });
          const output: GuideWritten = {
            modulesOn: on,
            guideForced: false,
            guideKept: null,
            notesKept: text !== null && readGuideFile(text).notes !== "",
            claudeWritten: false,
            geminiWritten: false,
          };
          if (g.kind === "same") return { noop: true as const, output };
          if (g.kind === "edited") return guideEdited("write it again");
          return plan({
            command: "guide",
            summary: `Wrote ${GUIDE_PATH} again for ${on.length ? on.join(", ") : "the core only"}`,
            data: { action: "write", modules: on, forced: g.backup },
            // Written by the store after the event, never from the journal or an undo image.
            undoable: false,
            output: {
              ...output,
              guideForced: g.backup,
              guideKept: g.backup ? guideBackupPath(ctx.seq) : null,
              notesKept: g.notesKept,
            },
          });
        }),
      );
      // Never over one that is there: the owner may have written their own.
      const missing = new Set<string>();
      for (const [file] of POINTER_FILES)
        if ((yield* store.readRaw(file)) === null) {
          yield* store.writeAtomic(file, claudeGuide);
          missing.add(file);
        }
      const o = {
        ...("noop" in r ? r.output : r.plan.output),
        claudeWritten: missing.has("CLAUDE.md"),
        geminiWritten: missing.has("GEMINI.md"),
      };
      const pointers = POINTER_FILES.filter(([file]) => missing.has(file))
        .map(
          ([file, agent]) =>
            ` Wrote ${file}, which points ${agent} at AGENTS.md.`,
        )
        .join("");
      const text = (d: GuideWritten) =>
        `${
          "noop" in r
            ? `Unchanged: ${GUIDE_PATH} already is the guide for ${d.modulesOn.length ? d.modulesOn.join(", ") : "the core only"}.`
            : `Wrote ${GUIDE_PATH} for ${d.modulesOn.length ? `the core and ${d.modulesOn.join(", ")}` : "the core only"}; ${d.notesKept ? `your notes under ${NOTES_HEADING} are kept` : `there were no notes under ${NOTES_HEADING} to carry over`}.${d.guideKept ? ` The hand-edited file is kept in ${d.guideKept}.` : ""}`
        }${pointers}`;
      return {
        command: "guide",
        revision: r.seq,
        warnings: "noop" in r ? r.warnings : r.plan.warnings,
        ...erased(o, text),
      } satisfies Success;
    }),
  );

const usage = (message: string) =>
  run(Effect.fail(bardoError("USAGE", message)));

export const guide = Command.make(
  "guide",
  {
    topic: Argument.String("topic").pipe(
      Argument.withDescription(
        "One part of the guide, such as rolls, secrets or a module's id (bardo guide lists them at the end)",
      ),
      Argument.optional,
    ),
    code: Argument.String("code").pipe(
      Argument.withDescription(
        "With errors: one refusal code, to print its line alone",
      ),
      Argument.optional,
    ),
    all: Flag.Boolean("all").pipe(
      Flag.withDescription(
        "The core and every topic, for the modules that are on",
      ),
      Flag.withDefault(false),
    ),
    withoutHardRules: Flag.Boolean("without-hard-rules").pipe(
      Flag.withDescription(
        "The core without its hard rules, for an agent whose skill or instructions already hold them",
      ),
      Flag.withDefault(false),
    ),
    write: Flag.Boolean("write").pipe(
      Flag.withDescription(
        "Write AGENTS.md again from the core and the modules that are on, keeping ## Your notes; also writes GEMINI.md when it is missing",
      ),
      Flag.withDefault(false),
    ),
    force: Flag.Boolean("force").pipe(
      Flag.withDescription(
        "With --write: replace an AGENTS.md edited by hand outside ## Your notes (a copy is kept)",
      ),
      Flag.withDefault(false),
    ),
  },
  (input) => {
    const topic = Option.getOrNull(input.topic);
    const code = Option.getOrNull(input.code);
    if (input.write && input.withoutHardRules)
      return usage(
        "--write writes the whole guide: leave out --without-hard-rules",
      );
    if (input.write && (topic !== null || input.all))
      return usage(
        "--write writes the whole guide: bardo guide --write, without a topic or --all",
      );
    if (input.write) return write(input.force);
    if (input.force)
      return usage("--force goes with --write: bardo guide --write --force");
    if (topic !== null && input.all)
      return usage("Give a topic or --all, not both");
    if (code !== null && topic !== "errors")
      return usage(
        "A code goes with the errors topic: bardo guide errors <CODE>",
      );
    if (input.withoutHardRules && (topic !== null || input.all))
      return usage(
        "--without-hard-rules leaves them out of the core: bardo guide --without-hard-rules, without a topic or --all",
      );
    return show(topic, code, input.all, input.withoutHardRules);
  },
).pipe(
  Command.withDescription(
    "This campaign's guide (AGENTS.md): the core; bardo guide <topic> one part of the rest, --all everything; --write writes AGENTS.md again",
  ),
);
