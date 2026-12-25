import {
  CONTENT_QUESTION,
  decideModulesAnswer,
  decideSetupAnswer,
  decideSetupAsk,
  decideSetupDone,
  isRefusal,
  LIMITS_QUESTION,
  limitText,
  MODULES_QUESTION,
  moduleLines,
  readSessionZero,
  SESSION_ZERO_PATH,
  type SetupView,
  setupView,
} from "@bardo/core";
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { bardoError, fromRefusal } from "../errors.ts";
import { erased, type Success } from "../output.ts";
import type { Store } from "../store.ts";
import { creationHintOf, creationRuleIds } from "./growthLines.ts";
import {
  guideForce,
  guideKeptBy,
  guideKeptLine,
  moduleLinesText,
  tablesCopiedLine,
} from "./moduleLines.ts";
import { needsOf } from "./needsLines.ts";
import { limitsRead, limitsShown } from "./safetyLines.ts";
import { gmFlag, open, run } from "./shared.ts";
import { hasOpenMainQuest } from "./storyFiles.ts";
import { tableFiles } from "./tableLines.ts";

/** Session zero as the commands see it: its status from the log, its answers from the file (read for the stale check). */
const sessionZero = (store: Store) =>
  Effect.gen(function* () {
    yield* store.read(SESSION_ZERO_PATH);
    const { phase, sessionZeroText } = yield* store.setupWorld;
    const sz = readSessionZero(sessionZeroText, phase);
    if (isRefusal(sz)) return yield* fromRefusal(sz);
    return { sz, phase };
  });

const stateLabel = {
  open: "open",
  answered: "answered",
  "you-decide": "you decide",
};

// Building comes before setup done: an agent that reads only this line still builds the character
// and the rules, and shows them to the player, before it closes session zero.
const BUILD =
  "Build the world and the characters from the answers (bardo add, bardo create, bardo rules add), and get the player's yes on their character and on each rule";
const finishLine = (main: boolean) =>
  main
    ? `Every question has an answer and the main quest is open. ${BUILD}, then run bardo setup done.`
    : `Every question has an answer. ${BUILD}. Make the main quest from the length-and-goal answer (bardo quest add "<title>" --kind main --goal "<goal>"), then run bardo setup done.`;

const PARTY_FORM =
  'Record it: bardo setup answer party "<the player\'s answer>" --players <n> (or --you-decide). --players counts the people who play, not their characters; with more than one, the players module switches on.';
const GAME_FORM =
  'Record it: bardo setup answer game "<the player\'s answer>" (or --you-decide). When the player names dice (2d6, d20, 3d6), add --dice <dice>: bardo saves them in bardo.json, and answering again with another --dice replaces them.';
const CONTENT_FORM =
  'Record it: bardo setup answer content violence=faded sex=off (or "none", or --you-decide). Topics: violence, sex, horror, language, drugs, cruelty; levels: off, faded, shown, explicit. Off becomes a line, faded a veil; lowering applies at once, and ask the player before you raise one.';
const DICE_FORM =
  'Record it: bardo setup answer dice "<the player\'s answer>" (or --you-decide). When the player rolls their own dice, add --rolled-by player (--rolled-by bardo changes it back).';
const recordLine = (id: string) =>
  id === "content"
    ? CONTENT_FORM
    : id === "party"
      ? PARTY_FORM
      : id === "game"
        ? GAME_FORM
        : id === "dice"
          ? DICE_FORM
          : `Record it: bardo setup answer ${id} "<the player's answer>" (or --you-decide).`;

const switchedLine = (way: "on" | "off", ids: unknown) =>
  Array.isArray(ids) && ids.length > 0
    ? [
        way === "on"
          ? `Switched on: ${ids.join(", ")}.`
          : `Switched off: ${ids.join(", ")}. Their files are kept; bardo module on <id> brings one back.`,
      ]
    : [];

function questionHelp(n: NonNullable<SetupView["nextQuestion"]>): string[] {
  return [
    `Next question: ${n.questionId} (${n.questionText})`,
    ...(n.whyAsk ? [`Why: ${n.whyAsk}`] : []),
    `Ask it in your own words, for example: "${n.askAs}"`,
    `If the player says "you decide": ${n.ifYouDecide}`,
    ...("creationHint" in n && typeof n.creationHint === "string"
      ? [n.creationHint]
      : []),
    ...("moduleChoices" in n && n.moduleChoices
      ? [
          "The modules (the core is always on):",
          ...moduleLinesText(n.moduleChoices, true),
          `Record it: bardo setup answer ${n.questionId} <ids...> (or none), with --you-decide when the player left it to you. It switches those modules on and the others off.`,
        ]
      : [recordLine(n.questionId)]),
  ];
}

function setupText(v: SetupView): string {
  const out: string[] = [];
  out.push(
    !v.onRecord
      ? "This campaign was made before session zero, so it counts as set up. You may still ask the player these questions and record the answers."
      : v.status === "done"
        ? `Session zero is done (${v.answeredCount} of ${v.questionCount} questions answered).`
        : `Session zero: ${v.answeredCount} of ${v.questionCount} questions answered. Play waits until it is done.`,
  );
  if (v.limitsText !== null)
    out.push(`Limits (lines and veils, always): ${v.limitsText}`);
  if (v.nextQuestion) out.push("", ...questionHelp(v.nextQuestion));
  else if (v.status === "setup") out.push("", finishLine(v.mainQuest));
  for (const a of v.everyQuestion ?? []) {
    out.push(
      "",
      `## ${a.questionText} [${a.questionId}${a.gmOwn ? ", your own" : ""}] ${stateLabel[a.answerState]}`,
    );
    if (a.answerText !== null) out.push(a.answerText);
    if (a.questionId === "party" || a.questionId === "game")
      out.push(recordLine(a.questionId));
  }
  return out.join("\n");
}

// The modules answer's evidence is the GM's: it quotes the rulebook.
const withoutWhy = (text: string) => text.replace(/ \(why: [\s\S]*\)$/, "");

const setupShow = (all: boolean, gm: boolean) =>
  run(
    Effect.gen(function* () {
      const store = yield* open;
      const { sz, phase } = yield* sessionZero(store);
      const main = yield* hasOpenMainQuest(store);
      const modules = moduleLines(yield* store.config);
      const view = setupView(
        sz,
        all,
        phase !== "legacy",
        main,
        modules,
        creationHintOf(yield* creationRuleIds(store)),
      );
      const everyQuestion = view.everyQuestion?.map((a) =>
        gm || a.questionId !== MODULES_QUESTION || a.answerText === null
          ? a
          : { ...a, answerText: withoutWhy(a.answerText) },
      );
      return {
        command: "setup",
        revision: (yield* store.state).revision,
        warnings: [],
        ...erased(
          {
            ...view,
            ...(everyQuestion ? { everyQuestion } : {}),
            limitsText: yield* limitsShown(store),
          },
          setupText,
        ),
      } satisfies Success;
    }),
  );

const setupAnswer = Command.make(
  "answer",
  {
    id: Argument.String("question").pipe(
      Argument.withDescription("The question's id, as bardo setup shows it"),
    ),
    answer: Argument.String("answer").pipe(
      Argument.withDescription(
        "The player's answer, in their words, in quotes (for modules: the module ids, or none)",
      ),
      Argument.atLeast(0),
    ),
    youDecide: Flag.Boolean("you-decide").pipe(
      Flag.withDescription(
        "The player left this question to the GM (for modules, still give the ids you chose)",
      ),
      Flag.withDefault(false),
    ),
    players: Flag.Int("players").pipe(
      Flag.withDescription(
        "With the party answer: how many people play (more than one switches the players module on)",
      ),
      Flag.optional,
    ),
    dice: Flag.String("dice").pipe(
      Flag.withDescription(
        "With the game answer: the dice the player named, saved in bardo.json (2d6, d20)",
      ),
      Flag.optional,
    ),
    rolledBy: Flag.String("rolled-by").pipe(
      Flag.withDescription(
        "With the dice answer: who rolls the party's dice, bardo or player (player lets roll --faces take their results)",
      ),
      Flag.optional,
    ),
    why: Flag.String("why").pipe(
      Flag.withDescription(
        "With the modules answer: what in the rulebook or the answers asks for each one",
      ),
      Flag.optional,
    ),
    force: guideForce,
  },
  (input) =>
    run(
      Effect.gen(function* () {
        const store = yield* open;
        const { sz } = yield* sessionZero(store);
        const main = yield* hasOpenMainQuest(store);
        if (input.id !== MODULES_QUESTION && Option.isSome(input.why))
          return yield* bardoError(
            "USAGE",
            "--why goes with the modules answer alone.",
          );
        if (
          input.id !== MODULES_QUESTION &&
          input.id !== CONTENT_QUESTION &&
          input.answer.length > 1
        )
          return yield* bardoError(
            "USAGE",
            `Put the answer in quotes: bardo setup answer ${input.id} "<the player's answer>".`,
          );
        const r = yield* store.commit((ctx) =>
          input.id === MODULES_QUESTION
            ? Effect.gen(function* () {
                return decideModulesAnswer(
                  {
                    ids: input.answer.flatMap((a) => a.split(/[\s,]+/)),
                    youDecide: input.youDecide,
                    why: Option.getOrNull(input.why),
                    force: input.force,
                  },
                  sz,
                  yield* store.config,
                  {
                    fighting: (ctx.state?.fight ?? null) !== null,
                    tables: yield* tableFiles(store),
                  },
                );
              })
            : Effect.gen(function* () {
                return decideSetupAnswer(
                  {
                    id: input.id,
                    answer:
                      input.id === CONTENT_QUESTION && input.answer.length
                        ? input.answer.join(" ")
                        : (input.answer[0] ?? null),
                    youDecide: input.youDecide,
                    players: Option.getOrNull(input.players),
                    dice: Option.getOrNull(input.dice),
                    rolledBy: Option.getOrNull(input.rolledBy),
                  },
                  sz,
                  yield* store.config,
                  input.id === LIMITS_QUESTION || input.id === CONTENT_QUESTION
                    ? yield* limitsRead(store)
                    : null,
                );
              }),
        );
        const out = "noop" in r ? r.output : r.plan.output;
        const o = {
          ...out,
          ...(out.questionId === MODULES_QUESTION && out.answerText !== null
            ? { answerText: withoutWhy(out.answerText) }
            : {}),
          guideKept: guideKeptBy(r),
        };
        // the next question's help, so the agent need not run bardo setup for it
        const after = yield* sessionZero(store);
        const view = setupView(
          after.sz,
          false,
          after.phase !== "legacy",
          main,
          moduleLines(yield* store.config),
          creationHintOf(yield* creationRuleIds(store)),
        );
        const text = (d: typeof o) =>
          [
            "noop" in r
              ? `Unchanged: ${d.questionId} already holds this answer.`
              : `Recorded ${d.questionId} (${d.questionText}): ${d.answerState === "you-decide" ? `left to the GM${d.answerText === null ? "" : `, who chose: ${d.answerText}`}` : d.answerText}`,
            ...("dice" in d && typeof d.dice === "string"
              ? [`The game's dice are ${d.dice}, saved in bardo.json.`]
              : []),
            ...("rolledBy" in d && typeof d.rolledBy === "string"
              ? [
                  d.rolledBy === "player"
                    ? "The player rolls the party's dice: record each roll with bardo roll … --faces."
                    : "Bardo rolls the dice.",
                ]
              : []),
            ...("tablesCopied" in d && Array.isArray(d.tablesCopied)
              ? tablesCopiedLine(d.tablesCopied)
              : []),
            ...("limitAdded" in d && d.limitAdded
              ? [
                  `The limits list now holds it whole as ${d.limitAdded.kind} ${d.limitAdded.id}${"limitReplaced" in d && d.limitReplaced ? ", in place of the earlier answer" : ""}, and every session shows the list first. If it names more than one, split it with the player: bardo limits add line|veil "<a few words>" for each, then bardo limits remove ${d.limitAdded.id}.`,
                ]
              : "limitReplaced" in d && d.limitReplaced
                ? [
                    `The earlier answer's limit is out of the list (${limitText(d.limitReplaced)}); the rest of the list stands.`,
                  ]
                : []),
            // mid-game, the answer switches modules: say which
            ...("switchedOn" in d && d.status !== "setup"
              ? switchedLine("on", d.switchedOn)
              : []),
            ...("switchedOff" in d && d.status !== "setup"
              ? switchedLine("off", d.switchedOff)
              : []),
            ...guideKeptLine(d.guideKept),
            ...("ratingLimits" in d && d.ratingLimits
              ? [
                  `The limits list now holds ${d.ratingLimits.map(limitText).join("; ")}.`,
                ]
              : []),
            ...("ratingRemoved" in d && d.ratingRemoved
              ? [
                  `Out of the limits list: ${d.ratingRemoved.map(limitText).join("; ")}.`,
                ]
              : []),
            d.nextQuestion && view.nextQuestion
              ? questionHelp(view.nextQuestion).join("\n")
              : d.status === "setup"
                ? finishLine(main)
                : "",
          ]
            .filter(Boolean)
            .join("\n");
        return {
          command: "setup",
          revision: r.seq,
          warnings: "noop" in r ? r.warnings : r.plan.warnings,
          ...erased(o, text),
        } satisfies Success;
      }),
    ),
).pipe(
  Command.withDescription(
    "Record the player's answer to one setup question (again to replace it); --you-decide when they leave it to the GM",
  ),
);

const setupAsk = Command.make(
  "ask",
  {
    question: Argument.String("question").pipe(
      Argument.withDescription("Your own setup question, in one line"),
    ),
  },
  (input) =>
    run(
      Effect.gen(function* () {
        const store = yield* open;
        const { sz } = yield* sessionZero(store);
        const r = yield* store.commit(() => decideSetupAsk(input.question, sz));
        return {
          command: "setup",
          revision: r.seq,
          warnings: r.plan.warnings,
          ...erased(
            r.plan.output,
            (d) =>
              `Added question ${d.questionId}: ${d.questionText}\nAsk the player, then bardo setup answer ${d.questionId} "<answer>".`,
          ),
        } satisfies Success;
      }),
    ),
).pipe(Command.withDescription("Add a setup question of your own"));

const setupDone = Command.make("done", {}, () =>
  run(
    Effect.gen(function* () {
      const store = yield* open;
      const { sz } = yield* sessionZero(store);
      const main = yield* hasOpenMainQuest(store);
      const r = yield* store.commit(() => decideSetupDone(sz, main));
      const o = {
        ...("noop" in r ? r.output : r.plan.output),
        stillNeeded: yield* needsOf(store, yield* store.config, false),
      };
      return {
        command: "setup",
        revision: r.seq,
        warnings: "noop" in r ? r.warnings : r.plan.warnings,
        ...erased(o, (d) =>
          [
            "noop" in r
              ? "Session zero was already done."
              : "Session zero is done: play can begin. Start the first scene from the opening answer.",
            ...d.stillNeeded,
          ].join("\n"),
        ),
      } satisfies Success;
    }),
  ),
).pipe(
  Command.withDescription(
    "Finish session zero: every question answered and an open main quest",
  ),
);

export const setup = Command.make(
  "setup",
  {
    all: Flag.Boolean("all").pipe(
      Flag.withDescription("List every question, its status and the answer"),
      Flag.withDefault(false),
    ),
    gm: gmFlag,
  },
  (input) => setupShow(input.all, input.gm),
).pipe(
  Command.withDescription(
    "Session zero: the next setup question to ask the player; --all lists every question and answer",
  ),
  Command.withSubcommands([setupAnswer, setupAsk, setupDone]),
);
