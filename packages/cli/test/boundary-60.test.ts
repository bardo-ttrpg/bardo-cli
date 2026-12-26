// Mutation tests (#60) for boundary.ts: `protect`, the last secrecy gate before anything is
// printed, run in this process on a real campaign.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  defaultConfig,
  makeLens,
  markData,
  parseEntityFile,
  redactStrings,
} from "@bardo/core";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  DATA_CLOSE,
  DATA_OPEN,
  dataRanges,
  emission,
  GM_REPLY_WHOLE,
  lastNet,
  type Outcome,
  PATHS_HIDDEN_HINT,
  protect,
  typedRefusal,
  UNVIEWABLE,
} from "../src/boundary.ts";
import { bardoError } from "../src/errors.ts";
import { NAMED_FOLDER_TEXTS, openStore } from "../src/store.ts";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

const base = { command: "x", revision: 99, data: null, warnings: [] };
const okOutcome = (over: Record<string, unknown> = {}): Outcome =>
  ({ ok: true, success: { ...base, text: "t", ...over } }) as Outcome;

interface Run {
  readonly gm?: boolean;
  readonly tolerant?: boolean;
  readonly typed?: readonly { label: string; value: string }[];
  readonly gmReply?: boolean;
  readonly commands?: readonly string[];
  readonly recorded?: { seq: number; command: string };
  readonly notices?: readonly {
    view?: "gm" | "player";
    code: string;
    message: string;
    path?: string;
  }[];
  readonly noStore?: boolean;
}
const prot = async (dir: string, outcome: Outcome, r: Run = {}) => {
  emission.begin({
    ...(r.gm === undefined ? {} : { gm: r.gm }),
    ...(r.tolerant === undefined ? {} : { tolerant: r.tolerant }),
  });
  emission.invoked(() => ({
    typed: r.typed ?? [],
    gmReply: r.gmReply ?? false,
    commands: new Set(r.commands ?? []),
    command: "",
  }));
  if (!r.noStore)
    emission.opened(
      await Effect.runPromise(
        openStore(dir).pipe(Effect.provide(NodeServices.layer)),
      ),
    );
  for (const n of r.notices ?? []) emission.notice(n);
  if (r.recorded) emission.committed(r.recorded);
  return Effect.runPromise(
    protect(outcome).pipe(Effect.provide(NodeServices.layer)),
  );
};

const T = (label: string, value: string) => ({ label, value });
const refuse = (
  message: string,
  hint: string | null,
  typed: readonly { label: string; value: string }[],
  opts: {
    gmReply?: boolean;
    commands?: string[];
    masks?: (t: string) => boolean;
    code?: string;
  } = {},
) => {
  const e = bardoError((opts.code ?? "BAD_INPUT") as never, message, hint);
  const r = typedRefusal(
    e,
    () => ({
      typed,
      gmReply: opts.gmReply ?? false,
      commands: new Set(opts.commands ?? []),
      command: "",
    }),
    opts.masks ?? (() => false),
  );
  return r === e ? "same" : { message: r.message, hint: r.hint };
};

describe("a party refusal repeats nothing typed (typedRefusal, issue #68)", () => {
  it("returns the refusal itself when nothing typed holds a word", () => {
    expect(refuse("No \u201cIde\u201d here", "h", [])).toBe("same");
    expect(refuse("No \u201cIde\u201d here", "h", [T("<a>", "?! ")])).toBe(
      "same",
    );
  });
  it("hides a typed value of several words, wherever it stands and in any case", () => {
    expect(
      refuse("No one called \u201cSister Ide\u201d here.", "Try bardo who", [
        T("<who>", "Sister Ide"),
      ]),
    ).toEqual({
      message: "No one called \u201c\u2026\u201d (<who>) here.",
      hint: "Try bardo who",
    });
    expect(
      refuse(
        "No one called \u201csister ide\u201d here, nor Sister Ide.",
        null,
        [T("<who>", "Sister Ide")],
      ),
    ).toEqual({
      message: "No one called \u201c\u2026\u201d (<who>) here, nor \u2026.",
      hint: null,
    });
    expect(
      refuse("Zo\u00eb Ide and ZO\u00cb ide", "", [T("<a>", "zo\u00eb Ide")]),
    ).toEqual({
      message: "\u2026 and \u2026",
      hint: null,
    });
  });
  it("a value never hides inside a longer word, and a regex character in it is plain text", () => {
    expect(refuse("xMara Vellx", "", [T("<a>", "Mara Vell")])).toBe("same");
    expect(refuse("see (a+b) c done", "", [T("<a>", "(a+b) c")])).toEqual({
      message: "see \u2026 done",
      hint: null,
    });
    expect(refuse("see ?a? done", "", [T("<a>", "?a? ")])).toEqual({
      message: "see \u2026 done",
      hint: null,
    });
    expect(refuse("x a|b c and ab", "", [T("<a>", "a|b c")])).toEqual({
      message: "x \u2026 and ab",
      hint: null,
    });
    expect(refuse("x a.b c and a.x c", "", [T("<a>", "a.b c")])).toEqual({
      message: "x \u2026 and a.x c",
      hint: null,
    });
  });
  it("hides each part a command splits a value into, the longest value first", () => {
    expect(
      refuse("bad alpha beta, gamma delta and eps zeta", "x", [
        T("<kv>", "alpha beta:gamma delta,eps zeta"),
      ]),
    ).toEqual({
      message: "bad \u2026, \u2026 and \u2026",
      hint: "x",
    });
    expect(
      refuse("bad alpha beta and alpha beta gamma", null, [
        T("<a>", "alpha beta"),
        T("<b>", "alpha beta gamma"),
      ]),
    ).toEqual({
      message: "bad \u2026 and \u2026",
      hint: null,
    });
    expect(
      refuse(
        "bad \u201calpha beta gamma\u201d and \u201calpha beta\u201d",
        null,
        [T("<a>", "alpha beta"), T("<b>", "alpha beta gamma")],
      ),
    ).toEqual({
      message: "bad \u201c\u2026\u201d (<b>) and \u201c\u2026\u201d (<a>)",
      hint: null,
    });
  });
  it("a quote sharing a word of two letters or more with anything typed reads \u201c\u2026\u201d and the argument", () => {
    expect(
      refuse("Unknown \u201cab\u201d here", null, [T("<n>", "ab")]),
    ).toEqual({ message: "Unknown \u201c\u2026\u201d (<n>) here", hint: null });
    expect(
      refuse("Unknown \u201cAB\u201d here", null, [T("<n>", "ab")]),
    ).toEqual({ message: "Unknown \u201c\u2026\u201d (<n>) here", hint: null });
    expect(refuse("Unknown \u201cx\u201d a", null, [T("<n>", "x")])).toBe(
      "same",
    );
    expect(refuse("Unknown \u201c12\u201d here", null, [T("<n>", "12")])).toBe(
      "same",
    );
    expect(
      refuse("Unknown \u201cMara\u201d in --at.", "use bardo where mara", [
        T("--at", "Mara Vell"),
      ]),
    ).toEqual({
      message: "Unknown \u201c\u2026\u201d (--at) in --at.",
      hint: "use bardo where \u2026",
    });
    expect(
      refuse("quote \u201cfirst\u201d and \u201csecond\u201d words", null, [
        T("<a>", "first"),
        T("<b>", "other"),
      ]),
    ).toEqual({
      message: "quote \u201c\u2026\u201d (<a>) and \u201csecond\u201d words",
      hint: null,
    });
    expect(
      refuse("Ide Caf\u00e9 \u201cCaf\u00e9\u201d stays", null, [
        T("<a>", "Caf\u00e9 Ide"),
      ]),
    ).toEqual({
      message: "Ide Caf\u00e9 \u201c\u2026\u201d (<a>) stays",
      hint: null,
    });
    // the first argument a word was typed for names it
    expect(
      refuse("no \u201cmara\u201d here", null, [
        T("<a>", "mara x"),
        T("<b>", "mara"),
      ]),
    ).toEqual({
      message: "no \u201c\u2026\u201d (<a>) here",
      hint: null,
    });
    // a quote that shares an id form (slug) of a typed word
    expect(
      refuse("no \u201cIde-Mara\u201d here", null, [T("<a>", "Ide Mara")]),
    ).toEqual({
      message: "no \u201c\u2026\u201d (<a>) here",
      hint: null,
    });
  });
  it("a flag's own value needs no label saying which flag", () => {
    expect(
      refuse("--until \u201csoon\u201d x", null, [T("--until", "soon")]),
    ).toEqual({
      message: "--until \u201c\u2026\u201d x",
      hint: null,
    });
  });
  it("a quote the lens would change reads \u201c\u2026\u201d with no argument", () => {
    const masks = (t: string) => t.includes("hidden");
    expect(
      refuse("A \u201chidden thing\u201d stays", null, [T("<a>", "zzz")], {
        masks,
      }),
    ).toEqual({
      message: "A \u201c\u2026\u201d stays",
      hint: null,
    });
    expect(
      refuse("A \u201copen thing\u201d stays", null, [T("<a>", "zzz")], {
        masks,
      }),
    ).toBe("same");
  });
  it("a stray quote mark leaves a run sharing a word with what was typed as \u2026", () => {
    expect(refuse("stray \u201cfirst here", null, [T("<a>", "first")])).toEqual(
      {
        message: "stray \u2026 here",
        hint: null,
      },
    );
    expect(refuse("stray first\u201d here", null, [T("<a>", "first")])).toEqual(
      {
        message: "stray \u2026 here",
        hint: null,
      },
    );
    expect(refuse("stray \u201csecond here", null, [T("<a>", "first")])).toBe(
      "same",
    );
  });
  it("a one-word value standing bare in a suggested command or file name reads \u2026", () => {
    expect(
      refuse("try --reveal debt now", "run bardo counter wren debt =debt", [
        T("--reveal", "debt"),
      ]),
    ).toEqual({
      message: "try --reveal \u2026 now",
      hint: "run bardo counter wren \u2026 =debt",
    });
    expect(
      refuse(
        "file tables/debt.md and rules/debt.md and npcs/debt.md missing",
        null,
        [T("<t>", "debt")],
      ),
    ).toEqual({
      message:
        "file tables/\u2026.md and rules/\u2026.md and npcs/debt.md missing",
      hint: null,
    });
    expect(
      refuse("--reveal debt-x and --reveal debt_y", null, [
        T("--reveal", "debt"),
      ]),
    ).toBe("same");
    // the name of one of the CLI's commands stays
    expect(
      refuse("try --reveal debt now", null, [T("--reveal", "debt")], {
        commands: ["debt"],
      }),
    ).toBe("same");
    expect(
      refuse("try --reveal Debt now", null, [T("--reveal", "DEBT")], {
        commands: ["debt"],
      }),
    ).toBe("same");
    // the pieces of a value (`carries` of `carries=1`)
    expect(
      refuse("bad key=value carries=1 here", "carries=1", [
        T("<kv>", "carries=1"),
      ]),
    ).toEqual({
      message: "bad key=value \u2026 here",
      hint: "\u2026",
    });
    expect(
      refuse("run bardo goto then bardo go nearby", null, [
        T("<a>", "nearby-x"),
      ]),
    ).toBe("same");
    expect(refuse("run bardo go nearby", null, [T("<a>", "nearby")])).toEqual({
      message: "run bardo go \u2026",
      hint: null,
    });
    expect(refuse("run bardo go nearby", null, [T("<a>", "n=near by")])).toBe(
      "same",
    );
    expect(
      refuse("run bardo go --at nearby", null, [T("<a>", "a_b nearby")]),
    ).toEqual({
      message: "run bardo go --at \u2026",
      hint: null,
    });
  });
  it("ends the hint by pointing to --gm-reply where the command has one", () => {
    expect(
      refuse("Mara Vell again", "hint!", [T("<a>", "Mara Vell")], {
        gmReply: true,
      }),
    ).toEqual({
      message: "\u2026 again",
      hint: `hint! ${GM_REPLY_WHOLE}`,
    });
    expect(
      refuse("Mara Vell again", "hint", [T("<a>", "Mara Vell")], {
        gmReply: true,
      }),
    ).toEqual({
      message: "\u2026 again",
      hint: `hint. ${GM_REPLY_WHOLE}`,
    });
    expect(
      refuse("Mara Vell again", "hint?", [T("<a>", "Mara Vell")], {
        gmReply: true,
      }),
    ).toEqual({
      message: "\u2026 again",
      hint: `hint? ${GM_REPLY_WHOLE}`,
    });
    expect(
      refuse("Mara Vell again", "hint.x", [T("<a>", "Mara Vell")], {
        gmReply: true,
      }),
    ).toEqual({
      message: "\u2026 again",
      hint: `hint.x. ${GM_REPLY_WHOLE}`,
    });
    expect(
      refuse("Mara Vell again", null, [T("<a>", "Mara Vell")], {
        gmReply: true,
      }),
    ).toEqual({
      message: "\u2026 again",
      hint: GM_REPLY_WHOLE,
    });
    expect(
      refuse("Mara Vell again", "", [T("<a>", "Mara Vell")], { gmReply: true }),
    ).toEqual({
      message: "\u2026 again",
      hint: GM_REPLY_WHOLE,
    });
    expect(refuse("Mara Vell again", "", [T("<a>", "Mara Vell")])).toEqual({
      message: "\u2026 again",
      hint: null,
    });
    // unchanged: no pointer either
    expect(
      refuse("Nothing typed appears", "hint", [T("<a>", "zzz")], {
        gmReply: true,
      }),
    ).toBe("same");
  });
  it("RECAP_LEAK keeps the quotes the lens would not change", () => {
    const recap = (
      gmReply: boolean,
      hint: string | null,
      message = "Leak \u201cMara Vell\u201d and \u201cfine\u201d and \u201cmara\u201d x",
    ) =>
      refuse(message, hint, [T("<a>", "mara")], {
        code: "RECAP_LEAK",
        gmReply,
        masks: (t) => t === "Mara Vell",
      });
    expect(recap(false, "rewrite")).toEqual({
      message:
        "Leak \u201c\u2026\u201d (<a>) and \u201cfine\u201d and \u201cmara\u201d x",
      hint: "rewrite",
    });
    expect(recap(true, "rewrite")).toEqual({
      message:
        "Leak \u201c\u2026\u201d (<a>) and \u201cfine\u201d and \u201cmara\u201d x",
      hint: `rewrite. ${GM_REPLY_WHOLE}`,
    });
    expect(recap(true, null, "Leak \u201cMara Vell\u201d x")).toEqual({
      message: "Leak \u201c\u2026\u201d (<a>) x",
      hint: GM_REPLY_WHOLE,
    });
    expect(recap(false, null, "Leak \u201cMara Vell\u201d x")).toEqual({
      message: "Leak \u201c\u2026\u201d (<a>) x",
      hint: null,
    });
    expect(recap(false, "rewrite", "Leak \u201cfine\u201d x")).toBe("same");
    // a masked quote that shares no typed word has no argument
    expect(
      refuse("Leak \u201cSera Voss\u201d x", "rewrite", [T("<a>", "mara")], {
        code: "RECAP_LEAK",
        masks: () => true,
      }),
    ).toEqual({ message: "Leak \u201c\u2026\u201d x", hint: "rewrite" });
  });
});

describe("typedRefusal: more of the rule", () => {
  it("hides a typed word with letters that do not decompose in the spelling an id gives it (#207)", () => {
    for (const [typed, spelled] of [
      ["S\u00f8ren", "Soren"],
      ["\u00deor", "Thor"],
      ["Stra\u00dfe", "Strasse"],
    ] as const)
      expect(
        refuse(`No \u201c${typed}\u201d, no \u201c${spelled}\u201d.`, null, [
          T("<who>", typed),
        ]),
      ).toEqual({
        message:
          "No \u201c\u2026\u201d (<who>), no \u201c\u2026\u201d (<who>).",
        hint: null,
      });
  });
  it("a value stands apart from the words around it, at either end", () => {
    const hit = (m: string) => refuse(m, null, [T("<a>", "Mara Vell")]);
    expect(hit("xMara Vell")).toBe("same");
    expect(hit("Mara Vellx")).toBe("same");
    expect(hit("1Mara Vell")).toBe("same");
    expect(hit("Mara Vell2")).toBe("same");
    expect(hit("Mara Vell.")).toEqual({ message: "\u2026.", hint: null });
    expect(hit("-Mara Vell-")).toEqual({ message: "-\u2026-", hint: null });
    const num = (m: string) => refuse(m, null, [T("<a>", "1 and 2")]);
    expect(num("x1 and 2")).toBe("same");
    expect(num("1 and 2x")).toBe("same");
    expect(num("a 1 and 2 b")).toEqual({ message: "a \u2026 b", hint: null });
    const accent = (m: string) =>
      refuse(m, null, [T("<a>", "\u00e9t\u00e9 chaud")]);
    expect(accent("x\u00e9t\u00e9 chaud")).toBe("same");
    expect(accent("\u00e9t\u00e9 chaudx")).toBe("same");
    expect(accent("un \u00e9t\u00e9 chaud!")).toEqual({
      message: "un \u2026!",
      hint: null,
    });
    // a value that starts or ends with a mark stands apart from nothing
    const sym = (m: string) => refuse(m, null, [T("<a>", "(a b)")]);
    expect(sym("x(a b)y")).toEqual({ message: "x\u2026y", hint: null });
  });
  it("a quote shares a word by its id form too", () => {
    expect(
      refuse("no \u201cCaf\u00e9\u201d here", null, [T("<a>", "cafe x")]),
    ).toEqual({
      message: "no \u201c\u2026\u201d (<a>) here",
      hint: null,
    });
    expect(
      refuse("no \u201czzz first\u201d here", null, [T("<a>", "first")]),
    ).toEqual({
      message: "no \u201c\u2026\u201d (<a>) here",
      hint: null,
    });
    // words with no id form share nothing with each other
    expect(
      refuse("no \u201c\u5929\u5730\u201d here", null, [
        T("<a>", "\u4e16\u754c"),
      ]),
    ).toBe("same");
    expect(
      refuse("no \u201c\u4e16\u754c\u201d here", null, [
        T("<a>", "\u4e16\u754c"),
      ]),
    ).toEqual({
      message: "no \u201c\u2026\u201d (<a>) here",
      hint: null,
    });
  });
  it("nothing typed that holds a word changes nothing, whatever the lens would mask", () => {
    const masks = () => true;
    expect(refuse("A \u201chidden\u201d x", null, [], { masks })).toBe("same");
    expect(
      refuse("A \u201chidden\u201d x", null, [T("<a>", "?!")], { masks }),
    ).toBe("same");
    expect(
      refuse(
        "A \u201chidden\u201d x",
        null,
        [T("<a>", "?!"), T("<b>", "zzz")],
        { masks },
      ),
    ).toEqual({
      message: "A \u201c\u2026\u201d x",
      hint: null,
    });
  });
  it("a part a command splits off with no word in it hides nothing", () => {
    expect(refuse("plain text here", null, [T("<a>", "alpha beta:")])).toBe(
      "same",
    );
    expect(refuse("plain, text", null, [T("<a>", ",alpha beta")])).toBe("same");
  });
  it("a single word typed is hidden only as an argument or a file name, never as plain text", () => {
    expect(
      refuse("no debt here, nor a carry-on", null, [
        T("<a>", "debt"),
        T("<b>", "carry-on"),
      ]),
    ).toBe("same");
    expect(refuse("run bardo go 12 then --at 12", null, [T("<n>", "12")])).toBe(
      "same",
    );
    expect(
      refuse("run bardo go 12 then --at x1", "bardo go 12", [
        T("<n>", "12 x1"),
      ]),
    ).toEqual({
      message: "run bardo go 12 then --at \u2026",
      hint: "bardo go 12",
    });
    expect(
      refuse("run --at debt", null, [T("<a>", "debt-x"), T("<b>", "debt")]),
    ).toEqual({
      message: "run --at \u2026",
      hint: null,
    });
    // a word a command is named is no secret, as a part of a value too
    expect(
      refuse("run --at go", null, [T("<a>", "a go")], { commands: ["go"] }),
    ).toBe("same");
    expect(
      refuse("run --at ab", null, [T("<a>", "a go ab")], { commands: ["go"] }),
    ).toEqual({
      message: "run --at \u2026",
      hint: null,
    });
  });
});

describe("dataRanges: where the parts of a text that came from data stand", () => {
  const O = DATA_OPEN;
  const C = DATA_CLOSE;
  it("lists each range, and skips an empty one", () => {
    expect(dataRanges(`a${O}bc${C}d${O}e${C}`, "abcde")).toEqual([
      [1, 3],
      [4, 5],
    ]);
    expect(dataRanges(`a${O}${C}b`, "ab")).toEqual([]);
    expect(dataRanges(`${O}a${C}`, "a")).toEqual([[0, 1]]);
  });
  it("is null for marks that do not pair up, or a text that is not the plain one", () => {
    expect(dataRanges(`${O}${O}a${C}`, "a")).toBeNull();
    expect(dataRanges(`${O}a${O}b${C}`, "ab")).toBeNull();
    expect(dataRanges(`a${C}`, "a")).toBeNull();
    expect(dataRanges(`${O}a`, "a")).toBeNull();
    expect(dataRanges(`a${O}b`, "ab")).toBeNull();
    expect(dataRanges(`a${O}b${C}`, "ax")).toBeNull();
    expect(dataRanges("ab", "abc")).toBeNull();
    expect(dataRanges("ab", "ab")).toEqual([]);
  });
});

describe("lastNet: the last net over a rendered text", () => {
  const ent = (t: string) => {
    const { header, body } = parseEntityFile(t);
    if (!header) throw new Error("no header");
    return [header.id, { path: `npcs/${header.id}.md`, header, body }] as const;
  };
  const lens = makeLens(
    { kind: "party" },
    {
      config: { ...defaultConfig("T"), party: ["wren"] },
      entities: new Map(
        [
          '---\nbardo: character\nid: wren\nname: "Wren"\n---\n',
          '---\nbardo: npc\nid: stranger\nname: "Turn"\nshown_as: "a short stranger"\n---\n',
          '---\nbardo: npc\nid: tall\nname: "Round"\nshown_as: "a tall stranger"\n---\n',
        ].map(ent),
      ),
      claims: [],
    },
  );
  type D = { a: string };
  const net = (render: (d: D) => string, data: D) => {
    const d = redactStrings(lens, data) as D;
    return lastNet(
      lens,
      render(d),
      render(markData(d, DATA_OPEN, DATA_CLOSE) as D),
    );
  };
  it("leaves Bardo's own word where campaign text does not touch it", () => {
    expect(net((d) => `Round 1: ${d.a}.`, { a: "Wren" })).toBe(
      "Round 1: Wren.",
    );
  });
  it("hides it when campaign text spells it, or sits against it", () => {
    expect(net((d) => `Round 1: ${d.a}.`, { a: "Turn" })).toBe(
      "Round 1: a short stranger.",
    );
    expect(net((d) => `Round${d.a}`, { a: "-Wren" })).toBe("Round-Wren");
    expect(net((d) => `${d.a}Round`, { a: "Wren-" })).toBe("Wren-Round");
    expect(net((d) => `Round 1: ${d.a}`, { a: "Round" })).toBe(
      "Round 1: a tall stranger",
    );
    expect(net((d) => `${d.a}rn waits. Round 1.`, { a: "Tu" })).toBe(
      "a short stranger waits. a tall stranger 1.",
    );
  });
  it("gives no exemption without marks, or to a text the renderer changed", () => {
    expect(lastNet(lens, "Round 1.", null)).toBe("a tall stranger 1.");
    expect(lastNet(lens, "Round 1.", "Round 1.")).toBe("Round 1.");
    expect(lastNet(lens, "Round 1.", `${DATA_OPEN}Round${DATA_CLOSE} 1.`)).toBe(
      "a tall stranger 1.",
    );
    expect(lastNet(lens, "Round 1.", `Round ${DATA_OPEN}1${DATA_CLOSE}.`)).toBe(
      "Round 1.",
    );
    // marks that do not pair up
    expect(lastNet(lens, "Round 1.", `Round ${DATA_OPEN}1.`)).toBe(
      "a tall stranger 1.",
    );
    // control characters go, and a text not in NFC gets no exemption
    expect(lastNet(lens, "Ro\u0001und 1.", null)).toBe("a tall stranger 1.");
    expect(lastNet(lens, "Ro\u0001und 1.", "Ro\u0001und 1.")).toBe(
      "a tall stranger 1.",
    );
    const decomposed = "Round 1 cafe\u0301.";
    expect(lastNet(lens, decomposed, decomposed)).toBe(
      "a tall stranger 1 caf\u00e9.",
    );
    const composed = "Round 1 caf\u00e9.";
    expect(lastNet(lens, composed, composed)).toBe("Round 1 caf\u00e9.");
  });
  it("leaves a number a hidden name spells alone inside Bardo's own bookkeeping", () => {
    const year = makeLens(
      { kind: "party" },
      {
        config: { ...defaultConfig("T"), party: ["wren"] },
        entities: new Map(
          [
            '---\nbardo: character\nid: wren\nname: "Wren"\n---\n',
            '---\nbardo: npc\nid: year\nname: "2026"\nshown_as: "a stranger"\n---\n',
          ].map(ent),
        ),
        claims: [],
      },
    );
    expect(lastNet(year, "on 2026-01-05", null)).toBe("on 2026-01-05");
    expect(lastNet(year, "in 2026", null)).toBe("in a stranger");
  });
  it("redacts bookkeeping words too", () => {
    expect(lastNet(lens, "Tu\u200brn", null)).toBe("a short stranger");
  });
});

// ev-1 adds Ghost (shown as "a pale shape"), whom the party has not met; ev-2 is a GM-only roll
// (r-1); ev-3 a record; ev-4 and ev-5 are rolls Tamsin makes (r-2, r-3); ev-6 a GM-only roll
// (r-4), after the last event the party sees.
let dir = "";
// the campaigns are built inside the first test that needs them (a failure then fails a test,
// which a mutant in the boundary's own code can cause: the setup runs its commands)
let built: Promise<void> | null = null;
beforeEach(async () => {
  built ??= (async () => {
    dir = copyExample();
    made.push(dir);
    for (const args of [
      ["add", "npc", "Ghost", "--at", "ford", "--shown-as", "a pale shape"],
      ["roll", "1d20", "--gm", "--reason", "ambush"],
      ["record", "Oda checks the mule."],
      ["roll", "1d20", "--who", "tamsin", "--reason", "first"],
      ["roll", "1d20", "--who", "tamsin", "--reason", "second"],
      ["roll", "1d20", "--gm", "--reason", "later"],
      ["add", "character", "Pip", "--at", "ford"],
      [
        "add",
        "npc",
        "Round",
        "--id",
        "circuit",
        "--at",
        "ford",
        "--shown-as",
        "a tall stranger",
      ],
      [
        "add",
        "npc",
        "2026",
        "--id",
        "year",
        "--at",
        "ford",
        "--shown-as",
        "a stranger",
      ],
    ]) {
      const r = await bardoIn(dir, ...args);
      expect(r.code, r.stdout + r.stderr).toBe(0);
    }
  })();
  await built;
}, 60_000 * SLOW);

const success = (p: Awaited<ReturnType<typeof prot>>) => {
  if (!p.ok) throw new Error(`refused: ${p.error.message}`);
  return p.success;
};
const refused = (p: Awaited<ReturnType<typeof prot>>) => {
  if (p.ok) throw new Error("not refused");
  return { code: p.error.code, message: p.error.message, hint: p.error.hint };
};

describe("protect: file paths", () => {
  it("shows a path as the party knows it, and says so once", async () => {
    const p = success(
      await prot(
        dir,
        okOutcome({
          text: "Ghost at npcs/ghost.md",
          data: { path: "npcs/ghost.md", other: "ghost" },
          warnings: [
            { code: "W", message: "Ghost", path: "npcs/ghost.md" },
            { code: "W", message: "m", path: ".bardo/ghost.json" },
          ],
        }),
      ),
    );
    expect(p.data).toEqual({ path: "npcs/[hidden].md", other: "[hidden]" });
    expect(p.warnings).toEqual([
      { code: "W", message: "a pale shape", path: "npcs/[hidden].md" },
      { code: "W", message: "m", path: ".bardo/[hidden].json" },
      {
        code: "PATHS_HIDDEN",
        message: `Some file paths are shown as the party knows them, with a hidden name replaced; to repair files, ${PATHS_HIDDEN_HINT}.`,
      },
    ]);
    expect(p.text).toBe("a pale shape at npcs/[hidden].md");
  });
  it("says nothing when no path changed, even if another field was redacted", async () => {
    const p = success(
      await prot(
        dir,
        okOutcome({
          data: { path: "sessions/a.md", other: "ghost", n: { path: 5 } },
          warnings: [{ code: "W", message: "Ghost", path: "sessions/a.md" }],
        }),
      ),
    );
    expect(p.data).toEqual({
      path: "sessions/a.md",
      other: "[hidden]",
      n: { path: 5 },
    });
    expect(p.warnings).toEqual([
      { code: "W", message: "a pale shape", path: "sessions/a.md" },
    ]);
  });
  it("finds a hidden path in an array, in nested data, or in the warnings alone", async () => {
    const nested = success(
      await prot(
        dir,
        okOutcome({ data: { list: [{ x: 1 }, [{ path: "npcs/ghost.md" }]] } }),
      ),
    );
    expect(nested.warnings.map((w) => w.code)).toEqual(["PATHS_HIDDEN"]);
    const deep = success(
      await prot(
        dir,
        okOutcome({ data: { a: { b: { path: "npcs/ghost.md" } } } }),
      ),
    );
    expect(deep.warnings.map((w) => w.code)).toEqual(["PATHS_HIDDEN"]);
    const onlyWarning = success(
      await prot(
        dir,
        okOutcome({
          warnings: [{ code: "W", message: "m", path: "npcs/ghost.md" }],
        }),
      ),
    );
    expect(onlyWarning.warnings.map((w) => w.code)).toEqual([
      "W",
      "PATHS_HIDDEN",
    ]);
    const notAPath = success(
      await prot(
        dir,
        okOutcome({ data: { file: "npcs/ghost.md", path: ["npcs/ghost.md"] } }),
      ),
    );
    expect(notAPath.warnings).toEqual([]);
  });
});

describe("protect: a path's bookkeeping", () => {
  it("leaves the digits of Bardo's own file names alone, and hides them in any other path", async () => {
    const p = success(
      await prot(
        dir,
        okOutcome({
          data: { path: "sessions/2026-01-05.md" },
          warnings: [
            { code: "W", message: "m", path: "sessions/2026-01-05.md" },
          ],
        }),
      ),
    );
    expect(p.data).toEqual({ path: "sessions/2026-01-05.md" });
    expect(p.warnings).toEqual([
      { code: "W", message: "m", path: "sessions/2026-01-05.md" },
    ]);
    const q = success(
      await prot(
        dir,
        okOutcome({
          data: { path: "notes/2026-01-05.md" },
          warnings: [{ code: "W", message: "m", path: "notes/2026-01-05.md" }],
        }),
      ),
    );
    expect(q.data).toEqual({ path: "notes/a stranger-01-05.md" });
    expect(q.warnings.map((w) => w.path)).toEqual([
      "notes/a stranger-01-05.md",
      undefined,
    ]);
    expect(q.warnings.map((w) => w.code)).toEqual(["W", "PATHS_HIDDEN"]);
  });
});

describe("protect: warnings", () => {
  it("adds the notices commands gave, in order, and redacts them", async () => {
    const p = success(
      await prot(
        dir,
        okOutcome({ warnings: [{ code: "A", message: "first" }] }),
        {
          notices: [{ code: "B", message: "Ghost nearby" }],
        },
      ),
    );
    expect(p.warnings).toEqual([
      { code: "A", message: "first" },
      { code: "B", message: "a pale shape nearby" },
    ]);
  });
  it("shows a warning marked for the GM to the GM alone, and one marked for a player to players", async () => {
    const warnings = [
      { code: "PLAIN", message: "all" },
      { code: "GM_ONLY", message: "gm", view: "gm" },
      { code: "PLAYER_ONLY", message: "player", view: "player" },
    ];
    const codes = (p: ReturnType<typeof success>) =>
      p.warnings.map((w) => w.code);
    const asParty = success(await prot(dir, okOutcome({ warnings })));
    const asGm = success(
      await prot(dir, okOutcome({ warnings }), { gm: true }),
    );
    expect(codes(asParty)).toEqual(["PLAIN", "PLAYER_ONLY"]);
    expect(codes(asGm)).toEqual(["PLAIN", "GM_ONLY"]);
    // the mark itself is never printed
    expect(asParty.warnings.every((w) => !("view" in w))).toBe(true);
    expect(asGm.warnings.every((w) => !("view" in w))).toBe(true);
    // a notice a command gave is filtered the same way
    const notices = [
      { code: "N_GM", message: "gm", view: "gm" as const },
      { code: "N_ALL", message: "all" },
    ];
    expect(codes(success(await prot(dir, okOutcome(), { notices })))).toEqual([
      "N_ALL",
    ]);
    expect(
      codes(success(await prot(dir, okOutcome(), { notices, gm: true }))),
    ).toEqual(["N_GM", "N_ALL"]);
  });
});

describe("protect: refusals", () => {
  it("redacts a refusal's message and hint through the party's lens", async () => {
    expect(
      refused(
        await prot(dir, {
          ok: false,
          error: bardoError(
            "BAD_FILE",
            "npcs/ghost.md would not read back",
            "fix ghost",
          ),
        }),
      ),
    ).toEqual({
      code: "BAD_FILE",
      message: "npcs/[hidden].md would not read back",
      hint: "fix [hidden]",
    });
  });
  it("names an unreadable table by its kind, keeping a hint that does not name it", async () => {
    const e = (hint: string | null) =>
      ({
        ok: false,
        error: bardoError(
          "BAD_FILE",
          "tables/ghost.md would not read",
          hint,
          "tables/ghost.md",
        ),
      }) as Outcome;
    expect(refused(await prot(dir, e("see tables/ghost.md")))).toEqual({
      code: "BAD_FILE",
      message: "A table's file would not read bardo check --gm names it.",
      hint: null,
    });
    expect(refused(await prot(dir, e("see the docs")))).toEqual({
      code: "BAD_FILE",
      message: "A table's file would not read bardo check --gm names it.",
      hint: "see the docs",
    });
    expect(refused(await prot(dir, e("see TABLES/GHOST.md")))).toMatchObject({
      hint: null,
    });
    expect(refused(await prot(dir, e("repair ghost")))).toMatchObject({
      hint: null,
    });
    expect(refused(await prot(dir, e("repair GHOST")))).toMatchObject({
      hint: null,
    });
    expect(refused(await prot(dir, e("repair table")))).toMatchObject({
      hint: "repair table",
    });
    expect(refused(await prot(dir, e(null)))).toMatchObject({ hint: null });
  });
  it("leaves a refusal about a path no party view hides, or with none, as the lens makes it", async () => {
    const other = refused(
      await prot(dir, {
        ok: false,
        error: bardoError(
          "BAD_FILE",
          "bardo.json would not read",
          "fix it",
          "bardo.json",
        ),
      }),
    );
    expect(other).toEqual({
      code: "BAD_FILE",
      message: "bardo.json would not read",
      hint: "fix it",
    });
    const folder = refused(
      await prot(dir, {
        ok: false,
        error: bardoError(
          "BAD_FILE",
          "tables/ would not read",
          "fix",
          "tables/",
        ),
      }),
    );
    expect(folder.message).toBe("tables/ would not read");
  });
  it("repeats nothing the GM typed in a party refusal, whatever else is in the reply", async () => {
    const r = refused(
      await prot(
        dir,
        {
          ok: false,
          error: bardoError(
            "BAD_INPUT",
            "No one called \u201cSister Ide\u201d here.",
            "h",
          ),
        },
        {
          typed: [T("<who>", "Sister Ide")],
        },
      ),
    );
    expect(r.message).toBe("No one called \u201c\u2026\u201d (<who>) here.");
    // the redaction still applies after it
    const g = refused(
      await prot(
        dir,
        {
          ok: false,
          error: bardoError(
            "BAD_INPUT",
            "No one called \u201cGhost\u201d here.",
            null,
          ),
        },
        {
          typed: [T("<who>", "ghost")],
          gmReply: true,
        },
      ),
    );
    expect(g.message).toBe("No one called \u201c\u2026\u201d (<who>) here.");
    expect(g.hint).toBe(GM_REPLY_WHOLE);
    // a quote the lens changes reads \u201c\u2026\u201d though nothing typed shares it
    const q = refused(
      await prot(
        dir,
        {
          ok: false,
          error: bardoError(
            "BAD_INPUT",
            "Not \u201cthe Ghost\u201d here.",
            null,
          ),
        },
        {
          typed: [T("<who>", "zzzz")],
        },
      ),
    );
    expect(q.message).toBe("Not \u201c\u2026\u201d here.");
    const fine = refused(
      await prot(
        dir,
        {
          ok: false,
          error: bardoError(
            "BAD_INPUT",
            "Not \u201cthe door\u201d here.",
            null,
          ),
        },
        {
          typed: [T("<who>", "zzzz")],
        },
      ),
    );
    expect(fine.message).toBe("Not \u201cthe door\u201d here.");
  });
  it("keeps the GM's refusal whole", async () => {
    const r = refused(
      await prot(
        dir,
        {
          ok: false,
          error: bardoError(
            "BAD_INPUT",
            "No one called \u201cGhost\u201d here.",
            "h",
          ),
        },
        {
          gm: true,
          typed: [T("<who>", "ghost")],
        },
      ),
    );
    expect(r).toEqual({
      code: "BAD_INPUT",
      message: "No one called \u201cGhost\u201d here.",
      hint: "h",
    });
  });
  it("replaces a NO_CAMPAIGN refusal's words unless they are the named-folder texts", async () => {
    const named = [...NAMED_FOLDER_TEXTS][0] ?? "";
    const other = [...NAMED_FOLDER_TEXTS][1] ?? "";
    const stock = bardoError("NO_CAMPAIGN");
    const noStore = { noStore: true } as const;
    const run = async (m: string, h: string | null, code = "NO_CAMPAIGN") =>
      refused(
        await prot(
          dir,
          { ok: false, error: bardoError(code as never, m, h) },
          noStore,
        ),
      );
    expect(await run(named, null)).toEqual({
      code: "NO_CAMPAIGN",
      message: named,
      hint: null,
    });
    expect(await run(named, other)).toEqual({
      code: "NO_CAMPAIGN",
      message: named,
      hint: other,
    });
    expect(await run(named, "something else")).toEqual({
      code: "NO_CAMPAIGN",
      message: stock.message,
      hint: null,
    });
    expect(await run("a path /home/gm/Ghost", null)).toEqual({
      code: "NO_CAMPAIGN",
      message: stock.message,
      hint: null,
    });
    expect(await run("a path", other)).toEqual({
      code: "NO_CAMPAIGN",
      message: stock.message,
      hint: null,
    });
    // another code keeps its words
    expect(await run("a path /home/gm", "h", "BAD_FILE")).toEqual({
      code: "BAD_FILE",
      message: "a path /home/gm",
      hint: "h",
    });
    // the GM's reply too
    expect(
      refused(
        await prot(
          dir,
          { ok: false, error: bardoError("NO_CAMPAIGN", "x", "y") },
          { gm: true, noStore: true },
        ),
      ),
    ).toMatchObject({ message: stock.message });
  });
});

describe("protect: a command that committed but whose output failed", () => {
  const failed: Outcome = {
    ok: false,
    error: bardoError("BAD_FILE", "x", null),
  };
  it("tells a player nothing of the event's number", async () => {
    expect(
      success(
        await prot(dir, failed, { recorded: { seq: 7, command: "record" } }),
      ),
    ).toEqual({
      command: "record",
      revision: 3,
      data: null,
      warnings: [
        {
          code: "OUTPUT_FAILED",
          message:
            "The change was recorded, but its output could not be shown (BAD_FILE). Do not run the command again: bardo history shows what happened.",
        },
      ],
      text: "Recorded.",
    });
  });
  it("tells the GM the number", async () => {
    expect(
      success(
        await prot(dir, failed, {
          gm: true,
          recorded: { seq: 7, command: "record" },
        }),
      ),
    ).toEqual({
      command: "record",
      revision: 7,
      data: null,
      warnings: [
        {
          code: "OUTPUT_FAILED",
          message:
            "The change was recorded as event 7, but its output could not be shown (BAD_FILE). Do not run the command again: bardo history shows what happened.",
        },
      ],
      text: "Recorded (event 7).",
    });
  });
  it("does the same when the renderer throws", async () => {
    const o = okOutcome({
      text: undefined,
      data: { a: 1 },
      render: () => {
        throw new Error("boom Ghost");
      },
    });
    expect(
      success(await prot(dir, o, { recorded: { seq: 3, command: "record" } }))
        .warnings[0]?.message,
    ).toBe(
      "The change was recorded, but its output could not be shown (INTERNAL). Do not run the command again: bardo history shows what happened.",
    );
    expect(refused(await prot(dir, o))).toEqual({
      code: "INTERNAL",
      message: "Unexpected error: boom a pale shape",
      hint: null,
    });
    expect(refused(await prot(dir, o, { gm: true }))).toEqual({
      code: "INTERNAL",
      message: "Unexpected error: boom Ghost",
      hint: null,
    });
  });
  it("keeps the success warnings and notices out of a recorded output failure only as the outcome says", async () => {
    const p = success(
      await prot(dir, failed, {
        recorded: { seq: 7, command: "record" },
        notices: [{ code: "N", message: "note" }],
      }),
    );
    expect(p.warnings.map((w) => w.code)).toEqual(["OUTPUT_FAILED", "N"]);
  });
});

describe("protect: rendering", () => {
  const seen: unknown[] = [];
  const spy = (data: unknown) => {
    seen.push(data);
    return `n=${JSON.stringify(data)}`;
  };
  it("renders a party's text from redacted data, and once more from marked data", async () => {
    seen.length = 0;
    const p = success(
      await prot(
        dir,
        okOutcome({ text: undefined, data: { who: "Ghost" }, render: spy }),
      ),
    );
    expect(seen).toEqual([
      { who: "a pale shape" },
      { who: `${DATA_OPEN}a pale shape${DATA_CLOSE}` },
    ]);
    expect(p.text).toBe('n={"who":"a pale shape"}');
  });
  it("renders a GM's text once, from the data as it is, with no marks", async () => {
    seen.length = 0;
    const p = success(
      await prot(
        dir,
        okOutcome({ text: undefined, data: { who: "Ghost" }, render: spy }),
        { gm: true },
      ),
    );
    expect(seen).toEqual([{ who: "Ghost" }]);
    expect(p.text).toBe('n={"who":"Ghost"}');
    expect("render" in p).toBe(false);
  });
  it("leaves Bardo's own word alone in rendered text, and hides a name it is in any other", async () => {
    const rendered = success(
      await prot(
        dir,
        okOutcome({
          text: undefined,
          data: { n: 1 },
          render: (d: { n: number }) => `Round ${d.n}: go.`,
        }),
      ),
    );
    expect(rendered.text).toBe("Round 1: go.");
    const typed = success(await prot(dir, okOutcome({ text: "Round 1: go." })));
    expect(typed.text).toBe("a tall stranger 1: go.");
    const campaign = success(
      await prot(
        dir,
        okOutcome({
          text: undefined,
          data: { who: "Round" },
          render: (d: { who: string }) => `Round 1: ${d.who}.`,
        }),
      ),
    );
    expect(campaign.text).toBe("Round 1: a tall stranger.");
  });
  it("a renderer that fails on marked data still gives its text", async () => {
    const p = success(
      await prot(
        dir,
        okOutcome({
          text: undefined,
          data: { who: "Ghost" },
          render: (d: { who: string }) => {
            if (d.who.includes(DATA_OPEN)) throw new Error("marks");
            return `Round 1: ${d.who}`;
          },
        }),
      ),
    );
    // the renderer treats marked data differently, so Bardo\u0027s word is hidden as well
    expect(p.text).toBe("a tall stranger 1: a pale shape");
  });
  it("shows an error a renderer's outcome carries through the same lens", async () => {
    const p = success(
      await prot(
        dir,
        okOutcome({
          error: { code: "E", message: "Ghost", hint: "ask Ghost" },
          text: "Ghost",
        }),
      ),
    );
    expect(p.error).toEqual({
      code: "E",
      message: "a pale shape",
      hint: "ask a pale shape",
    });
    const none = success(
      await prot(
        dir,
        okOutcome({ error: { code: "E", message: "m", hint: null } }),
      ),
    );
    expect(none.error).toEqual({ code: "E", message: "m", hint: null });
    expect("error" in success(await prot(dir, okOutcome()))).toBe(false);
  });
});

describe("protect: control characters", () => {
  const dirty = {
    text: "te\u0001xt",
    data: { "k\u0002ey": "va\u0003l", list: ["a\u0001b"], n: 3, nil: null },
    warnings: [{ code: "W", message: "me\u0001ss", path: "pa\u0001th" }],
    error: { code: "E", message: "er\u0001r", hint: "hi\u0001nt" },
  };
  const clean = {
    text: "text",
    data: { key: "val", list: ["ab"], n: 3, nil: null },
    warnings: [{ code: "W", message: "mess", path: "path" }],
    error: { code: "E", message: "err", hint: "hint" },
  };
  it("are stripped from everything the GM sees", async () => {
    const p = success(await prot(dir, okOutcome(dirty), { gm: true }));
    expect({
      text: p.text,
      data: p.data,
      warnings: p.warnings,
      error: p.error,
    }).toEqual(clean);
    const noError = success(
      await prot(dir, okOutcome({ text: "t\u0001", data: null }), { gm: true }),
    );
    expect("error" in noError).toBe(false);
    expect(noError.text).toBe("t");
    const noPath = success(
      await prot(dir, okOutcome({ warnings: [{ code: "W", message: "m" }] }), {
        gm: true,
      }),
    );
    expect(noPath.warnings).toEqual([{ code: "W", message: "m" }]);
  });
  it("are stripped from everything a player sees", async () => {
    const p = success(await prot(dir, okOutcome(dirty)));
    expect({
      text: p.text,
      data: p.data,
      warnings: p.warnings,
      error: p.error,
    }).toEqual(clean);
  });
  it("a key with one is redacted once stripped", async () => {
    const p = success(
      await prot(dir, okOutcome({ data: { "gh\u0001ost": 1, ghosts: 2 } })),
    );
    expect(p.data).toEqual({ "[hidden]": 1, ghosts: 2 });
    const g = success(
      await prot(dir, okOutcome({ data: { "gh\u0001ost": 1 } }), { gm: true }),
    );
    expect(g.data).toEqual({ ghost: 1 });
  });
  it("a refusal's words are stripped too", async () => {
    const r = refused(
      await prot(
        dir,
        { ok: false, error: bardoError("BAD_INPUT", "a\u0001b", "c\u0001d") },
        { gm: true },
      ),
    );
    expect(r).toEqual({ code: "BAD_INPUT", message: "ab", hint: "cd" });
  });
  it("a GM's render output is stripped, and its data too", async () => {
    const p = success(
      await prot(
        dir,
        okOutcome({
          text: undefined,
          data: { a: "x\u0001y" },
          render: (d: { a: string }) => `r:${d.a}`,
        }),
        { gm: true },
      ),
    );
    expect(p.text).toBe("r:xy");
  });
});

describe("protect: the party view cannot be built", () => {
  let broken = "";
  let brokenBuilt: Promise<void> | null = null;
  beforeEach(async () => {
    brokenBuilt ??= (async () => {
      broken = copyExample();
      made.push(broken);
      for (const args of [
        ["add", "npc", "Ghost", "--at", "ford", "--shown-as", "a pale shape"],
      ]) {
        const r = await bardoIn(broken, ...args);
        expect(r.code, r.stdout + r.stderr).toBe(0);
      }
      writeFileSync(
        join(broken, "npcs/ghost.md"),
        "---\nbardo: npc\nid: [\n---\n",
      );
    })();
    await brokenBuilt;
  }, 60_000 * SLOW);
  it("refuses with the code and a hint that says to run check", async () => {
    expect(
      refused(
        await prot(broken, {
          ok: false,
          error: bardoError("BAD_INPUT", "Ghost", "h"),
        }),
      ),
    ).toEqual({
      code: "BAD_INPUT",
      message: bardoError("BAD_INPUT").message,
      hint: UNVIEWABLE,
    });
    expect(
      refused(
        await prot(broken, {
          ok: false,
          error: bardoError("LOCK_TIMEOUT", "x", "h"),
        }),
      ).hint,
    ).toMatch(/^Try again\. Bardo never takes the lock/);
    expect(
      refused(
        await prot(broken, {
          ok: false,
          error: bardoError("CAMPAIGN_TOO_NEW", "x", "h"),
        }),
      ).hint,
    ).toMatch(/^Update Bardo/);
  });
  it("shows nothing of a success", async () => {
    expect(
      refused(
        await prot(broken, okOutcome({ text: "Ghost", data: { a: "Ghost" } })),
      ),
    ).toEqual({
      code: "BAD_FILE",
      message: bardoError("BAD_FILE").message,
      hint: UNVIEWABLE,
    });
  });
  it("says a recorded command was recorded, and shows nothing", async () => {
    expect(
      success(
        await prot(broken, okOutcome({ text: "Ghost", data: { a: "Ghost" } }), {
          recorded: { seq: 4, command: "x" },
        }),
      ),
    ).toEqual({
      command: "x",
      revision: 0,
      data: null,
      warnings: [
        {
          code: "VIEW_UNAVAILABLE",
          message:
            "The command was recorded, but the party view could not be built afterwards, so its output is withheld. Run bardo check.",
        },
      ],
      text: "Done.",
    });
    const f = success(
      await prot(
        broken,
        { ok: false, error: bardoError("BAD_FILE", "x", null) },
        { recorded: { seq: 4, command: "x" } },
      ),
    );
    expect(f.text).toBe("Done.");
    expect(f.warnings.map((w) => w.code)).toEqual(["VIEW_UNAVAILABLE"]);
  });
  it("is built tolerantly for a command that asks to be", async () => {
    const p = success(
      await prot(broken, okOutcome({ text: "Ghost", data: { a: "Ghost" } }), {
        tolerant: true,
      }),
    );
    expect(p.text).toBe("a pale shape");
  });
  it("shows the GM what it shows without a view", async () => {
    expect(
      success(await prot(broken, okOutcome({ text: "Ghost" }), { gm: true }))
        .text,
    ).toBe("Ghost");
  });
});

// The party saw ev-3 (its event 1), ev-4 (2) and ev-5 (3); the rolls Tamsin made are r-4 and r-5
// (its r-1 and r-2). r-2 and r-6 are GM-only rolls, and ev-6 comes after the last event it saw.
const A = "r-4";
const B = "r-5";
describe("protect: the view's own numbers (issue #96)", () => {
  const ids = (
    data: unknown,
    over: Record<string, unknown> = {},
    run: Run = {},
  ) => prot(dir, okOutcome({ data, ...over }), run);
  it("counts the events the party saw: the last seen, not the campaign's count", async () => {
    expect(success(await ids(null)).revision).toBe(3);
    expect(success(await ids(null, {}, { gm: true })).revision).toBe(99);
  });
  it("prints a roll or event id by the view's number, in the places Bardo puts one", async () => {
    const p = success(
      await ids({
        event: "ev-5",
        id: B,
        expr: "1d20",
        roll: A,
        oracleRoll: A,
        voided: [B, A],
        attacker: { id: A },
        defender: { id: B },
        rolls: [{ id: B, rerollOf: A }],
        events: [{ rolls: [A], rerollOf: B, id: "ev-5" }],
        draftRolls: [{ id: A }],
        effects: { rolls: [{ id: B }], applied: [{ roll: A }] },
        periods: [{ roll: A, applied: [{ roll: B }] }],
        madeStats: [{ roll: B }],
        tablePicks: [{ pickRoll: A, pickNested: [{ pickRoll: B }] }],
      }),
    );
    expect(p.data).toEqual({
      event: "ev-3",
      id: "r-2",
      expr: "1d20",
      roll: "r-1",
      oracleRoll: "r-1",
      voided: ["r-2", "r-1"],
      attacker: { id: "r-1" },
      defender: { id: "r-2" },
      rolls: [{ id: "r-2", rerollOf: "r-1" }],
      events: [{ rolls: ["r-1"], rerollOf: "r-2", id: "ev-5" }],
      draftRolls: [{ id: "r-1" }],
      effects: { rolls: [{ id: "r-2" }], applied: [{ roll: "r-1" }] },
      periods: [{ roll: "r-1", applied: [{ roll: "r-2" }] }],
      madeStats: [{ roll: "r-2" }],
      tablePicks: [{ pickRoll: "r-1", pickNested: [{ pickRoll: "r-2" }] }],
    });
  });
  it("leaves alone an id where Bardo put none: typed text, entity ids, other keys", async () => {
    const data = {
      note: B,
      other: "ev-5",
      list: [B, "ev-5"],
      event: "ev-5x",
      roll: `${B}x`,
      rolls: [{ id: `${B}x`, name: B }],
      events: [{ id: "ev-5", event: "ev-5x" }],
      facts: { [B]: B, event: B },
      nested: { id: B, roll: B, deep: { event: "ev-5" } },
    };
    expect(success(await ids(data)).data).toEqual(data);
  });
  it("matches an id exactly: a variant of a roll, never a longer word", async () => {
    const odd = [
      "r-5-",
      "xr-5",
      "r-5-w",
      "r-5-1-1",
      "R-5",
      "r-",
      "r-5 ",
      " r-5",
      "r-5-w1x",
      "r-5-1x",
    ];
    const p = success(
      await ids({ roll: "r-5-1", oracleRoll: "r-5-w2", voided: odd }),
    );
    expect(p.data).toEqual({ roll: "r-0", oracleRoll: "r-0", voided: odd });
    expect(success(await ids({ event: "ev-" })).data).toEqual({ event: "ev-" });
    expect(success(await ids({ event: "xev-5", roll: "x" })).data).toEqual({
      event: "xev-5",
      roll: "x",
    });
    expect(
      success(await ids({ event: "ev-5 ", id: "r-5 ", expr: "x" })).data,
    ).toEqual({ event: "ev-5 ", id: "r-5 ", expr: "x" });
  });
  it("names rolls in the messages of the warnings Bardo wrote, only real ones", async () => {
    const msg = "see r-5 and r-4 and r-99 and ev-5 and r-5-w1 and xr-5";
    const want = "see r-2 and r-1 and r-99 and ev-5 and r-5-w1 and xr-5";
    const warnings = [
      "REROLL",
      "LABELLED_REPEAT",
      "ROLL_WITHOUT_REASON",
      "OTHER",
    ].map((code) => ({ code, message: msg }));
    const p = success(await ids(null, { warnings }));
    const shown = p.warnings.map((w) => w.message);
    expect(shown).toEqual([want, want, want, msg]);
    // a warning in data, as check reports them
    const c = success(
      await ids({
        warnings: [
          { code: "REROLL", message: B },
          { code: "REROLL", message: 5 },
          { message: B },
          { code: 5, message: B },
        ],
        errors: [{ code: "REROLL", message: B }],
        other: [{ code: "REROLL", message: B }],
        message: B,
      }),
    );
    expect(c.data).toEqual({
      warnings: [
        { code: "REROLL", message: "r-2" },
        { code: "REROLL", message: 5 },
        { message: B },
        { code: 5, message: B },
      ],
      errors: [{ code: "REROLL", message: "r-2" }],
      other: [{ code: "REROLL", message: B }],
      message: B,
    });
    const other = success(
      await ids({
        warnings: [{ code: "REROLL", message: B, detail: B, rolls: [B] }],
      }),
    );
    expect(other.data).toEqual({
      warnings: [{ code: "REROLL", message: "r-2", detail: B, rolls: [B] }],
    });
    const root = success(
      await ids([
        { code: "REROLL", message: B },
        { code: "OTHER", message: B },
      ]),
    );
    expect(root.data).toEqual([
      { code: "REROLL", message: "r-2" },
      { code: "OTHER", message: B },
    ]);
    // a roll that never was is not renumbered
    expect(
      success(
        await ids(null, { warnings: [{ code: "REROLL", message: "r-3" }] }),
      ).warnings[0]?.message,
    ).toBe("r-3");
  });
  it("a root `id` with no `expr` is an entity's, and stays", async () => {
    expect(
      (success(await ids({ id: B, expr: "1d6" })).data as { id: string }).id,
    ).toBe("r-2");
    expect(
      (
        success(await ids({ id: B, name: "x", rolls: [{ id: B }] })).data as {
          id: string;
        }
      ).id,
    ).toBe(B);
    expect(
      (
        success(await ids({ id: B, name: "x", rolls: [{ id: B }] })).data as {
          rolls: { id: string }[];
        }
      ).rolls[0]?.id,
    ).toBe("r-2");
  });
  it("names in a text or an error only the ids it rewrote, exactly", async () => {
    const p = success(
      await ids(
        { id: B, expr: "1d20", event: "ev-5" },
        {
          text: "Rolled r-5 at ev-5; not r-4 or r-55 or xr-5.",
          error: { code: "E", message: "r-5 and ev-5 and r-4", hint: "r-5" },
        },
      ),
    );
    expect(p.text).toBe("Rolled r-2 at ev-3; not r-4 or r-55 or xr-5.");
    expect(p.error).toEqual({
      code: "E",
      message: "r-2 and ev-3 and r-4",
      hint: "r-2",
    });
    const unwritten = success(
      await ids(null, {
        text: "r-5 ev-5",
        error: { code: "E", message: "r-5", hint: null },
      }),
    );
    expect(unwritten.text).toBe("r-5 ev-5");
    expect(unwritten.error).toEqual({ code: "E", message: "r-5", hint: null });
  });
  it("a refusal's words name only what was rewritten: none", async () => {
    const r = refused(
      await prot(dir, {
        ok: false,
        error: bardoError("BAD_INPUT", "r-5 ev-5", "r-5"),
      }),
    );
    expect(r).toMatchObject({ message: "r-5 ev-5", hint: "r-5" });
  });
  it("renders a text from data that already holds the view's numbers", async () => {
    const o = okOutcome({
      text: undefined,
      data: { id: B, expr: "1d20" },
      render: (d: { id: string }) => `Roll ${d.id}`,
    });
    const p = success(await prot(dir, o));
    expect(p.text).toBe("Roll r-2");
    expect(p.data).toEqual({ id: "r-2", expr: "1d20" });
    const gm = success(await prot(dir, o, { gm: true }));
    expect(gm.text).toBe("Roll r-5");
    expect(gm.data).toEqual({ id: B, expr: "1d20" });
  });
  it("counts a character's view for --as, and --for in brief alone", async () => {
    const data = { id: B, expr: "1d20", event: "ev-5" };
    const asWren = success(await ids(data, {}, { typed: [T("--as", "wren")] }));
    const asTamsin = success(
      await ids(data, {}, { typed: [T("--as", "tamsin")] }),
    );
    const party = success(await ids(data));
    const hist = async (who: string) => {
      const r = await bardoIn(dir, "history", "--as", who, "--json");
      return JSON.parse(r.stdout) as { revision: number };
    };
    expect(asWren.revision).toBe((await hist("wren")).revision);
    expect(asTamsin.revision).toBe((await hist("tamsin")).revision);
    expect(party.revision).toBe(3);
    // Pip, far from it all, saw none of it: its numbers are its own (r-0), not the campaign's
    const asPip = success(await ids(data, {}, { typed: [T("--as", "pip")] }));
    expect(asPip.revision).toBe((await hist("pip")).revision);
    expect(asPip.revision).toBe(0);
    expect(asPip.data).toEqual({ id: "r-0", expr: "1d20", event: "ev-0" });
    // --for in another command is a duration
    expect(
      success(await ids(data, {}, { typed: [T("--for", "wren")] })),
    ).toEqual(party);
    const forBrief = success(
      await ids(data, { command: "brief" }, { typed: [T("--for", "wren")] }),
    );
    expect(forBrief.revision).toBe(asWren.revision);
    expect(forBrief.data).toEqual(asWren.data);
    const forPip = success(
      await ids(data, { command: "brief" }, { typed: [T("--for", "pip")] }),
    );
    expect(forPip.revision).toBe(0);
    expect(forPip.data).toEqual({ id: "r-0", expr: "1d20", event: "ev-0" });
    const forOther = success(
      await ids(data, { command: "history" }, { typed: [T("--for", "pip")] }),
    );
    expect(forOther.revision).toBe(3);
    expect(forOther.data).toEqual({ id: "r-2", expr: "1d20", event: "ev-3" });
    const briefNoFor = success(
      await ids(data, { command: "brief" }, { typed: [T("--at", "pip")] }),
    );
    expect(briefNoFor.revision).toBe(3);
    // --as wins over --for
    const both = success(
      await ids(
        data,
        { command: "brief" },
        { typed: [T("--for", "tamsin"), T("--as", "wren")] },
      ),
    );
    expect(both.revision).toBe(asWren.revision);
    expect(both.data).toEqual(asWren.data);
    // a refusal has no --for to read
    const failed = refused(
      await prot(
        dir,
        { ok: false, error: bardoError("BAD_INPUT", "x", null) },
        { typed: [T("--for", "nobody")] },
      ),
    );
    expect(failed.code).toBe("BAD_INPUT");
  });
  // No command reaches this with a success. An --as (or brief's --for) that names an unknown id,
  // an NPC or a character outside the party is refused by the command itself (USAGE, core's
  // viewRefusal; brief checks the party itself), and --gm returns before any counting. A
  // character file or knowledge file that cannot be read fails the command's own fail-closed view
  // build, and protect's party view (which reads the same files and more) before this runs: the
  // reply is BAD_FILE with no details. Checked with the built bin on a copy of the example
  // campaign for every command that takes --as. This test only pins what viewCount does with a
  // view it cannot build: it counts nothing (revision 0) and rewrites nothing; it is not a
  // behaviour a player view may rely on.
  it("counts nothing and rewrites nothing for a character view it cannot build (never reached from the CLI)", async () => {
    const p = success(
      await ids(
        { id: B, expr: "1d20", event: "ev-5" },
        {},
        { typed: [T("--as", "nobody")] },
      ),
    );
    expect(p.revision).toBe(0);
    expect(p.data).toEqual({ id: B, expr: "1d20", event: "ev-5" });
  });
});
