import {
  badLine,
  defaultConfig,
  LIMITS_PATH,
  MAX_CAMPAIGN_NAME,
  modulesOn,
  newSessionZero,
  type Plan,
  QUESTS_PATH,
  refuse,
  SESSION_ZERO_PATH,
  serializeConfig,
  serializeLimits,
  serializeSessionZero,
  validCampaignName,
  type Warning,
} from "@bardo/core";
import { Effect, FileSystem, Path } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { NOT_PLAIN_JSON, SETTINGS_FILES, whyKept } from "../agentSettings.ts";
import { emission } from "../boundary.ts";
import { chooseName } from "../campaignName.ts";
import { bardoError, errorText, fromRefusal } from "../errors.ts";
import { askLine, atTerminal, type Success } from "../output.ts";
import { locateCampaign, openStore } from "../store.ts";
import {
  agentsGuide,
  claudeGuide,
  geminiGuide,
  readme,
} from "../templates/guide.ts";
import {
  bardo,
  committed,
  explicitCampaign,
  opt,
  run,
  storeOptions,
} from "./shared.ts";

const FILES = [
  "bardo.json",
  SESSION_ZERO_PATH,
  LIMITS_PATH,
  "README.md",
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
];
const FOLDERS = [
  "characters",
  "npcs",
  "places",
  "things",
  "rules",
  "rules/world",
  "knowledge",
  "sessions",
  "story",
  ".bardo",
];

export const init = Command.make(
  "init",
  {
    dir: Argument.String("dir").pipe(
      Argument.withDescription("Folder for the new campaign (default: here)"),
      Argument.optional,
    ),
    name: Flag.String("name").pipe(
      Flag.withDescription("Campaign name (default: the folder name)"),
      Flag.optional,
    ),
    here: Flag.Boolean("here").pipe(
      Flag.withDescription(
        "Make the campaign in a folder that already holds files",
      ),
      Flag.withDefault(false),
    ),
  },
  (input) =>
    run(
      Effect.gen(function* () {
        const root = yield* bardo;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const asking =
          opt(input.dir) === null &&
          opt(input.name) === null &&
          !input.here &&
          explicitCampaign(root.campaign) === null &&
          !root.json &&
          atTerminal();
        const asked = asking
          ? yield* Effect.promise(() => chooseName(askLine))
          : null;
        if (asking && asked === null)
          return yield* bardoError(
            "USAGE",
            "No campaign name was given. Nothing was created.",
            'Run bardo init again, or name the folder yourself: bardo init the-lost-bell --name "The Lost Bell".',
          );
        const dir = path.resolve(
          process.cwd(),
          asked?.slug ??
            opt(input.dir) ??
            explicitCampaign(root.campaign) ??
            ".",
        );
        const holds = (rel: string) =>
          fs
            .exists(path.join(dir, ...rel.split("/")))
            .pipe(Effect.orElseSucceed(() => false));
        if (
          asked !== null &&
          (yield* fs.exists(dir).pipe(Effect.orElseSucceed(() => false))) &&
          !(yield* fs.readDirectory(dir).pipe(
            Effect.map((names) => names.includes(".bardo")),
            Effect.orElseSucceed(() => false),
          ))
        )
          return yield* bardoError(
            "CAMPAIGN_EXISTS",
            `A folder called ${asked.slug} already exists here. Nothing was created.`,
            "Run bardo init again with a different name.",
          );
        const made = bardoError(
          "CAMPAIGN_EXISTS",
          `${dir} already holds bardo.json.`,
        );
        if (yield* holds("bardo.json")) return yield* made;
        const found = yield* fs
          .stat(dir)
          .pipe(Effect.orElseSucceed(() => null));
        if (found !== null && found.type !== "Directory")
          return yield* bardoError(
            "USAGE",
            `${dir} is a file, and bardo init makes a campaign in a folder. Nothing was created.`,
            "Name a new folder: bardo init <dir>.",
          );
        const held = yield* fs
          .readDirectory(dir)
          .pipe(Effect.orElseSucceed((): string[] => []));
        // a folder holding .bardo/ is a campaign another init is making, or one whose init stopped:
        // its lock tells which, below
        if (!input.here && held.length > 0 && !held.includes(".bardo"))
          return yield* bardoError(
            "USAGE",
            `${dir} is not empty, and bardo init makes a campaign in a new or empty folder. Nothing was created.`,
            "Name a new folder (bardo init <dir>), or pass --here to make the campaign in this folder anyway.",
          );
        for (const f of FOLDERS) {
          const at = path.join(dir, ...f.split("/"));
          const info = yield* fs
            .stat(at)
            .pipe(Effect.orElseSucceed(() => null));
          if (info !== null && info.type !== "Directory")
            return yield* bardoError(
              "BAD_FILE",
              `${at} is a file where bardo init makes the ${f}/ folder. Nothing was created.`,
              "Run bardo init in an empty folder, or move that file out of the way first.",
            );
        }
        const planted = Effect.gen(function* () {
          for (const rel of [SESSION_ZERO_PATH, QUESTS_PATH, LIMITS_PATH])
            if (yield* holds(rel))
              return refuse(
                "CAMPAIGN_EXISTS",
                `${dir} already holds ${rel}, from another campaign. Nothing was created.`,
                "Run bardo init in an empty folder, or move that story/ folder out of the way first.",
              );
          return null;
        });
        // before anything is made, and again under the lock, where another init may have written them
        const plantedNow = yield* planted;
        if (plantedNow) return yield* fromRefusal(plantedNow);
        const given = asked?.name ?? opt(input.name);
        if (given !== null && !validCampaignName(given.trim()))
          return yield* bardoError(
            "BAD_TEXT",
            badLine("The campaign name", given.trim(), MAX_CAMPAIGN_NAME),
          );
        const derived = path.basename(dir).trim();
        const name =
          given?.trim() || (validCampaignName(derived) ? derived : "Campaign");
        const outer = yield* Effect.result(
          locateCampaign(null, null, path.dirname(dir)),
        );
        const nested: Warning[] =
          outer._tag === "Success"
            ? [
                {
                  code: "NESTED_CAMPAIGN",
                  message: `${outer.success} holds another campaign, and this one lies inside it. Bardo commands run in this folder act on this campaign, never that one; if you meant to add to that campaign, delete this folder.`,
                },
              ]
            : [];
        yield* fs
          .makeDirectory(dir, { recursive: true })
          .pipe(Effect.mapError((e) => bardoError("INTERNAL", errorText(e))));
        const store = yield* openStore(dir, storeOptions());
        // The party view applies to what init made or finished, and to the store's own refusals,
        // which can name a campaign file; init's own refusals name only the folder, and no view
        // could be built for them before there is a bardo.json.
        const lensed = (e: { readonly code: string }) =>
          e.code === "CAMPAIGN_EXISTS" || e.code === "INIT_STOPPED"
            ? Effect.void
            : Effect.sync(() => emission.opened(store));
        return yield* Effect.gen(function* () {
          // An init holds the campaign's lock from before it makes a folder until bardo.json is
          // written, so one that waited for it finds the campaign made, or what a stopped one left.
          if (held.includes(".bardo") && !input.here) {
            const left = yield* store.locked(
              Effect.gen(function* () {
                if (yield* holds("bardo.json")) return "made";
                const list = (rel: string) =>
                  fs
                    .readDirectory(path.join(dir, rel))
                    .pipe(Effect.orElseSucceed((): string[] => []));
                return (yield* list(".")).some((n) => n !== ".bardo") ||
                  (yield* list(".bardo")).some((n) => !n.startsWith("lock"))
                  ? "stopped"
                  : "nothing";
              }),
            );
            if (left === "made") return yield* made;
            if (left === "stopped")
              return yield* bardoError(
                "INIT_STOPPED",
                `${dir} holds a campaign whose bardo init stopped part-way: it has no bardo.json yet. Nothing was changed.`,
                "Run the same bardo init again with --here to finish it; the files it already wrote are kept.",
              );
          }
          // an init that stopped after writing its journal is finished by the journal, not again
          if (held.includes(".bardo") && (yield* store.recover)) {
            const finished = (yield* store.config).name;
            return {
              command: "init",
              revision: (yield* store.state).revision,
              data: { dir, name: finished, files: FILES, folders: FOLDERS },
              warnings: nested,
              text: `Finished campaign “${finished}” in ${dir}, whose bardo init had stopped part-way. It starts in session zero: play waits until the player has answered the setup questions.\nNext: bardo setup, then ask the player its question.`,
            } satisfies Success;
          }
          const config = defaultConfig(name);
          const allowed: string[] = [];
          const r = yield* store.commit(() =>
            Effect.gen(function* () {
              if (yield* holds("bardo.json"))
                return refuse("CAMPAIGN_EXISTS", made.message);
              const plantedThen = yield* planted;
              if (plantedThen) return plantedThen;
              for (const f of FOLDERS)
                yield* fs
                  .makeDirectory(path.join(dir, ...f.split("/")), {
                    recursive: true,
                  })
                  .pipe(
                    Effect.mapError((e) =>
                      bardoError("INTERNAL", errorText(e)),
                    ),
                  );
              const warnings: Warning[] = [...nested];
              for (const [file, text] of [
                ["README.md", readme(name)],
                ["AGENTS.md", agentsGuide(name, modulesOn(config))],
                ["CLAUDE.md", claudeGuide],
                ["GEMINI.md", geminiGuide],
              ] as const) {
                if ((yield* store.readRaw(file)) !== null)
                  warnings.push({
                    code: "KEPT_EXISTING",
                    message: `${file} already exists and was kept.`,
                    path: file,
                  });
                else yield* store.writeAtomic(file, text);
              }
              for (const f of SETTINGS_FILES) {
                const kept = (why: string) =>
                  warnings.push({
                    code: "KEPT_EXISTING",
                    message: `${f.path} was kept: ${why}. Bardo commands are not pre-approved there.`,
                    path: f.path,
                  });
                const read = yield* Effect.result(store.readRaw(f.path));
                if (read._tag === "Failure") {
                  kept(whyKept(read.failure, "read"));
                  continue;
                }
                const change = f.make(read.success);
                if (change === "has") allowed.push(f.path);
                else if (change === "left") kept(NOT_PLAIN_JSON);
                else {
                  const wrote = yield* Effect.result(
                    store.writeAtomic(f.path, change),
                  );
                  if (wrote._tag === "Failure")
                    kept(whyKept(wrote.failure, "write"));
                  else allowed.push(f.path);
                }
              }
              return {
                command: "init",
                summary: `Created campaign ${name}`,
                data: { name, setup: true },
                changes: [
                  { path: "bardo.json", content: serializeConfig(config) },
                  {
                    path: SESSION_ZERO_PATH,
                    content: serializeSessionZero(newSessionZero()),
                  },
                  { path: LIMITS_PATH, content: serializeLimits([]) },
                ],
                adopt: [],
                rolls: [],
                voids: [],
                undoes: null,
                undoable: false,
                output: { dir, name, files: FILES, folders: FOLDERS, allowed },
                warnings,
              } satisfies Plan;
            }),
          );
          const pre =
            allowed.length > 0
              ? `\nBardo commands (and nothing else) run without asking in ${allowed.join(", ")}; delete those files, or the bardo line in them, to be asked again.`
              : "";
          return committed(
            r,
            `Created campaign “${name}” in ${dir}. It starts in session zero: play waits until the player has answered the setup questions.${pre}\n${
              asked === null
                ? "Next: bardo setup, then ask the player its question."
                : `Next: open the folder ${path.basename(dir)} with your agent and ask it to be your Game Master.`
            }`,
          );
        }).pipe(
          Effect.tap(() => Effect.sync(() => emission.opened(store))),
          Effect.tapError(lensed),
        );
      }),
    ),
).pipe(
  Command.withDescription(
    "Create a campaign folder: bardo.json, AGENTS.md, CLAUDE.md, GEMINI.md and the folders",
  ),
);
