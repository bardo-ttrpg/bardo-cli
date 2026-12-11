// Facts the guide states that the code decides: its limits, which commands wait for session
// zero, what a paused game still takes, which exit-3 refusals may be run again, and that the
// core names no module command. Each is tested against the code, so the prose cannot go stale.
import { readFileSync } from "node:fs";
import {
  ERROR_CODES,
  EVENT_SPECS,
  MAX_NESTING,
  MODULE_IDS,
  runsWhilePaused,
} from "@bardo/core";
import { describe, expect, it } from "vitest";
import {
  agentsGuide,
  guideAll,
  guideTopic,
  skillGuide,
} from "../src/templates/guide.ts";

const SOURCE = readFileSync(
  new URL("../src/templates/guide.ts", import.meta.url),
  "utf8",
);

describe("limits come from the constants that enforce them (#183)", () => {
  it("the guide's source types none of them as a literal", () => {
    for (const literal of [
      /\b3650\b/,
      /at most 24\b/,
      /\(at most 30\)/,
      /up to 60 characters/,
      /\b2 to 12\b/,
      /at most 30 of them/,
      /and 100 days/,
    ])
      expect(SOURCE).not.toMatch(literal);
  });
  it("renders each limit", () => {
    const g = guideAll("X", MODULE_IDS);
    for (const s of [
      "up to 3650 days",
      "a rule states at most 24",
      "(at most 30)",
      "up to 60 characters",
      "2 to 12 segments",
      "at most 30 of them and 100 days",
    ])
      expect(g, s).toContain(s);
  });
  it("keeps the nesting depth a word, tied to its constant", () => {
    expect(MAX_NESTING).toBe(4);
    expect(guideAll("X", MODULE_IDS)).toContain("four containers deep");
  });
});

const words = (text: string) => new Set(text.match(/[a-z][a-z-]*/g));
/** What session zero's text says of the commands that wait, and of those that stay open. */
const lists = (on: readonly string[]) => {
  const t = guideTopic("session-zero", on) ?? "";
  const cut = (from: string, to: string) =>
    t.slice(t.indexOf(from), t.indexOf(to)).replace(/`/g, "");
  return {
    waits: words(cut("refuses the commands that play (", "SETUP_PENDING")),
    open: words(cut("Building stays open:", "So does character creation")),
  };
};
/** The command of an event, as the guide names it: the files' upkeep is `check`. */
const named = (command: string) =>
  ["accept", "repair"].includes(command) ? "check" : command;

describe("session zero's lists follow the events' gates (#183)", () => {
  it("every command that plays is named among those that wait, every one that builds among those that stay open", () => {
    const missing: string[] = [];
    for (const spec of EVENT_SPECS) {
      if (["init", "upgrade"].includes(spec.command)) continue;
      const { waits, open } = lists(
        spec.module === "core" ? [] : [spec.module],
      );
      const word = named(spec.command);
      if (spec.gate === "play" && !waits.has(word))
        missing.push(
          `${spec.command}/${spec.action} plays: not in the waits list`,
        );
      if (spec.gate === "build" && !open.has(word))
        missing.push(
          `${spec.command}/${spec.action} builds: not in the open list`,
        );
    }
    expect(missing).toEqual([]);
  });
});

describe("a paused game (#182)", () => {
  const core = agentsGuide("X", []);
  const safety = guideTopic("safety", []) ?? "";
  const upkeep =
    "the limits answer of session zero and the files' own upkeep (`check --accept`, `check --fix`, `guide --write`)";
  it("the core and the safety topic name the same exceptions", () => {
    const line = core.split("\n").find((l) => l.startsWith("- `PAUSED`")) ?? "";
    expect(line).toContain(
      `every change but \`undo\`, \`limits\`, \`pause\`, \`resume\`, ${upkeep} refuses`,
    );
    expect(safety).toContain(
      `every change but \`undo\`, \`limits\`, \`pause\`, \`resume\`, ${upkeep} refuses`,
    );
  });
  it("those are the events a pause lets through", () => {
    const through = new Set(
      EVENT_SPECS.filter((s) => runsWhilePaused(s.command, {})).map(
        (s) => s.command,
      ),
    );
    expect([...through].sort()).toEqual(
      [
        "accept",
        "guide",
        "limits",
        "pause",
        "repair",
        "undo",
        "upgrade",
      ].sort(),
    );
    expect(
      runsWhilePaused("setup", { action: "answer", question: "limits" }),
    ).toBe(true);
  });
});

describe("exit 3 is a conflict, not always a retry (#182)", () => {
  const conflicts = Object.entries(ERROR_CODES).filter(
    ([, [k]]) => k === "conflict",
  );
  const retried = conflicts
    .filter(([, [, text]]) => /Run the command again|Try again/.test(text))
    .map(([code]) => code);
  it("the guide retries exactly the conflicts whose message says to", () => {
    expect(retried).toEqual(["STALE", "LOCK_TIMEOUT"]);
    const core = agentsGuide("X", []);
    expect(core).toContain(
      "- Exit 3 (`STALE`, `LOCK_TIMEOUT`): when no other `bardo` command runs, run the same command once more.",
    );
    for (const [code] of conflicts)
      if (!retried.includes(code)) expect(core).not.toContain(`\`${code}\`):`);
  });
  it("no guide text tells the agent to run any exit 3 again", () => {
    expect(guideAll("X", MODULE_IDS)).not.toContain(
      "conflict (run the command again)",
    );
    expect(conflicts.length).toBeGreaterThan(retried.length);
  });
});

describe("the core names no module command (#180)", () => {
  it("not even as a bare word", () => {
    const bare = (c: string) => new RegExp(`\`${c}[\` ]`);
    for (const g of [agentsGuide("X", []), skillGuide()])
      for (const c of [
        "fight start",
        "item roll",
        "oracle",
        "pay",
        "buy",
        "sell",
      ])
        expect(g, c).not.toMatch(bare(c));
  });
});

describe("the secrets lists come from the commands (#180)", () => {
  it("the core names the core's secret changes, the topic every one that is on", () => {
    const core = agentsGuide("X", []);
    expect(core).toContain("(`bardo roll <dice> --gm`)");
    for (const c of ["roll", "table roll", "record", "set", "thread add"])
      expect(core, c).toContain(`\`${c}\``);
    const all = guideTopic("secrets", MODULE_IDS) ?? "";
    for (const c of ["item roll", "puzzle add", "faction join", "exit", "bond"])
      expect(all, c).toContain(`\`${c}\``);
    expect(guideTopic("secrets", []) ?? "").not.toContain("`item roll`");
  });
});
