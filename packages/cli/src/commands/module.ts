import {
  decideModuleSwitch,
  isModuleOn,
  type ModuleLine,
  moduleListView,
} from "@bardo/core";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { erased, type Success } from "../output.ts";
import {
  guideForce,
  guideKeptBy,
  guideKeptLine,
  moduleLinesText,
  tablesCopiedLine,
} from "./moduleLines.ts";
import { needsOf, switchStateOf } from "./needsLines.ts";
import { gmReplyFlag, guarded, open, run } from "./shared.ts";
import { tableFiles } from "./tableLines.ts";

const listText = (d: { moduleList: readonly ModuleLine[] }) =>
  [
    "Modules (the core is always on):",
    ...moduleLinesText(d.moduleList, true),
    "Switch them with bardo module on <id>... or bardo module off <id>... A module that is off keeps its files.",
  ].join("\n");

const ids = Argument.String("ids").pipe(
  Argument.withDescription("Module ids, as bardo module lists them"),
  Argument.atLeast(1),
);

const switchCommand = (on: boolean) =>
  Command.make(
    on ? "on" : "off",
    { ids, force: guideForce, gmReply: gmReplyFlag },
    (input) =>
      guarded(input.gmReply, (view) =>
        Effect.gen(function* () {
          const { store } = yield* view;
          const r = yield* store.commit((ctx) =>
            Effect.gen(function* () {
              return decideModuleSwitch(
                { on, ids: input.ids, force: input.force },
                yield* store.config,
                {
                  fighting: (ctx.state?.fight ?? null) !== null,
                  tables: yield* tableFiles(store),
                },
              );
            }),
          );
          // of the modules named that are now on (or off), so running it again reports too
          const config = yield* store.config;
          const named = input.ids.filter((id) => isModuleOn(config, id) === on);
          const o = {
            ...("noop" in r ? r.output : r.plan.output),
            guideKept: guideKeptBy(r),
            stillNeeded: on
              ? yield* needsOf(store, config, input.gmReply, named)
              : [],
            // entity-derived, so it may tell of hidden things: the GM's reply alone
            switchNotes: input.gmReply
              ? yield* switchStateOf(store, on, named)
              : [],
          };
          const text = (d: typeof o) => {
            const changed = on ? d.switchedOn : d.switchedOff;
            return [
              changed.length === 0
                ? `Unchanged: ${input.ids.join(", ")} ${input.ids.length > 1 ? "were" : "was"} already ${on ? "on" : "off"}.`
                : on
                  ? `Switched on: ${changed.join(", ")}. ${changed.length > 1 ? "Their" : "Its"} commands, view lines and guide section are back.`
                  : `Switched off: ${changed.join(", ")}. ${changed.length > 1 ? "Their" : "Its"} commands, view lines and guide section are hidden; ${changed.length > 1 ? "their" : "its"} files are kept.`,
              ...tablesCopiedLine(d.tablesCopied),
              ...guideKeptLine(d.guideKept),
              ...d.stillNeeded,
              ...d.switchNotes,
              ...(input.gmReply
                ? []
                : [
                    `bardo module ${on ? "on" : "off"} <ids> --gm-reply also shows what ${on ? "went stale while off" : "is left stranded"}.`,
                  ]),
              ...moduleLinesText(d.moduleList),
            ].join("\n");
          };
          return {
            command: "module",
            revision: r.seq,
            warnings: "noop" in r ? r.warnings : r.plan.warnings,
            data: o,
            text,
          };
        }),
      ),
  ).pipe(
    Command.withDescription(
      on
        ? "Switch modules on: their commands, view lines and guide section"
        : "Switch modules off: hides their commands, view lines and guide section, keeps their files",
    ),
  );

export const module = Command.make("module", {}, () =>
  run(
    Effect.gen(function* () {
      const store = yield* open;
      const config = yield* store.config;
      return {
        command: "module",
        revision: (yield* store.state).revision,
        warnings: [],
        ...erased(moduleListView(config), listText),
      } satisfies Success;
    }),
  ),
).pipe(
  Command.withDescription(
    "The modules: which are on, and what each is good for; on|off <id>... switches them",
  ),
  Command.withSubcommands([switchCommand(true), switchCommand(false)]),
);
