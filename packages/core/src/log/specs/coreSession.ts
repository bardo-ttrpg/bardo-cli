import { actions, any, hidden, kind, summary } from "./shared.ts";
import type { Data } from "./types.ts";

/** A switch of modules, which tells what is coming: no player view reads it, in old logs either. */
export const switchesModules = (e: {
  readonly command: string;
  readonly data: Data;
}) =>
  e.command === "module" ||
  (e.command === "setup" && e.data.question === "modules");

export const initSpec = kind({
  command: "init",
  action: "*",
  module: "core",
  gate: "build",
  writes: ["config", "session-zero", "limits"],
  parse: any,
  player: summary,
  story: false,
});

// A format-1 campaign's upgrade to format 2, before the first command that changes it.
export const upgradeSpec = kind({
  command: "upgrade",
  action: "*",
  module: "core",
  gate: "build",
  writes: ["config"],
  parse: any,
  player: hidden,
  story: false,
  upgradesFirst: false,
});

// bardo guide --write: AGENTS.md is written after it, outside the event's files, so undo has nothing of it to take back.
export const guideSpecs = actions(["write"], {
  command: "guide",
  module: "core",
  gate: "build",
  writes: [],
  parse: any,
  player: hidden,
  story: false,
  guide: "write",
});

export const moduleSpecs = actions(["on", "off"], {
  command: "module",
  module: "core",
  gate: "build",
  // Switching the oracle on copies the starter inspiration tables its twist rolls on.
  writes: ["config", "table"],
  parse: any,
  player: hidden,
  story: false,
  guide: "switch",
});

export const setupSpecs = actions(
  ["answer", "ask", "done"],
  {
    command: "setup",
    module: "core",
    gate: "build",
    // The modules answer switches the modules it names on in the same event, with their files;
    // the limits answer joins the limits list.
    writes: ["session-zero", "config", "table", "limits"],
    parse: any,
    player: summary,
  },
  {
    answer: {
      guide: "switch",
      player: (s) => (switchesModules(s.e) ? null : summary(s)),
    },
  },
);

// The table's limits are public: every view reads each change. They change at any time.
export const limitsSpecs = actions(["add", "remove"], {
  command: "limits",
  module: "core",
  gate: "build",
  writes: ["limits"],
  parse: any,
  player: summary,
  story: false,
});

// A safety stop and its end: every view reads that the game paused, never the GM's reason.
export const pauseSpecs = actions<Data>(["pause", "resume"], {
  command: "pause",
  module: "core",
  gate: "build",
  writes: [],
  parse: any,
  player: ({ data }) =>
    data.action === "resume"
      ? "The game resumes."
      : data.action === "pause"
        ? "The game is paused: a safety stop."
        : null,
  story: false,
});

export const rulesSpecs = actions(
  ["add", "put", "approve"],
  {
    command: "rules",
    module: "core",
    gate: "build",
    writes: ["rule", "calendar"],
    parse: any,
    player: hidden,
  },
  { approve: { player: summary } },
);

// Play sessions: every player view sees one start and end, and the recap, which is theirs.
export const sessionSpecs = actions<Data>(["start", "end"], {
  command: "session",
  module: "core",
  gate: "play",
  writes: ["play-sessions"],
  parse: any,
  player: summary,
  story: false,
});

export const undoSpec = kind({
  command: "undo",
  action: "*",
  module: "core",
  gate: "build",
  writes: "*",
  parse: any,
  player: ({ e, shown }) => {
    const s = shown(e.undoes);
    return s === null ? null : `Undid event ${e.undoes}: ${s}`;
  },
  story: false,
  // undo may take the upgrade itself back
  upgradesFirst: false,
});

export const repairSpecs = ["accept", "repair"].map((command) =>
  kind({
    command,
    action: "*",
    module: "core",
    gate: "build",
    writes: "*",
    parse: any,
    player: hidden,
    story: false,
  }),
);
