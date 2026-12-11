// Review m10b-sight-log round 1, P3-3: on a command that changes something, --gm means only "the
// change is the GM's secret; nobody sees it". The flag that only shows the GM's full reply is
// --gm-reply, and it changes nothing anyone sees. Read-only views keep --gm as their GM view.
// This lists every command's GM flags, so neither meaning can drift onto the other's commands.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT_CODES, MODULE_IDS } from "@bardo/core";
import { afterAll, describe, expect, it } from "vitest";
import { command } from "../src/commands.ts";
import { GM_FLAGS } from "../src/templates/gmFlags.ts";
import { guideAll } from "../src/templates/guide.ts";
import { GM_REPLY_HINT, takesGmReply, usageMessage } from "../src/usage.ts";
import { bardoBin, bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

interface Node {
  buildHelpDoc(path: string[]): {
    flags: { name: string; description: unknown }[];
  };
  subcommands: { commands: (Node & { name: string })[] }[];
}

const described = (d: unknown) => JSON.stringify(d ?? "");

const walked = () => {
  const out = new Map<string, Map<string, string>>();
  const walk = (c: Node, path: string[]) => {
    out.set(
      path.join(" "),
      new Map(
        c
          .buildHelpDoc(path)
          .flags.map((f) => [f.name, described(f.description)] as const),
      ),
    );
    for (const g of c.subcommands)
      for (const s of g.commands) walk(s, [...path, s.name]);
  };
  walk(command as unknown as Node, []);
  return out;
};

describe("--gm and --gm-reply mean one thing each (review m10b P3-3)", () => {
  const commands = walked();
  it("the list names every command", () => {
    expect([...commands.keys()].sort()).toEqual(Object.keys(GM_FLAGS).sort());
  });
  for (const [name, want] of Object.entries(GM_FLAGS))
    it(`${name || "bardo"}: ${want.gm === null ? "no --gm" : `--gm (${want.gm})`}${want.reply ? ", --gm-reply" : ""}`, () => {
      const flags = commands.get(name) ?? new Map<string, string>();
      expect(flags.has("gm"), "--gm").toBe(want.gm !== null);
      expect(flags.has("gm-reply"), "--gm-reply").toBe(want.reply);
      // --gm-reply says it changes nothing anyone sees; a secret --gm never calls itself a reply
      if (want.reply)
        expect(flags.get("gm-reply")).toContain("changes nothing anyone sees");
      if (want.gm === "secret")
        expect(flags.get("gm")).not.toMatch(/view of the reply/i);
    });
});

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

describe("--gm on a change with no secret form is refused; --gm-reply changes nothing anyone sees", () => {
  it(
    "condition and counter in front of the party: --gm refused, --gm-reply public",
    async () => {
      const dir = copyExample();
      made.push(join(dir, ".."));
      expect((await bardoIn(dir, "setup", "done")).code).toBe(0);
      const log = async () =>
        (await bardoIn(dir, "history", "-n", "100", "--json")).stdout;
      const before = await log();
      for (const args of [
        ["condition", "wren", "add", "tired", "--gm"],
        ["counter", "wren", "hp", "-1", "--gm"],
        ["give", "brass-key", "--to", "wren", "--gm"],
        ["time", "advance", "1m", "--gm"],
      ]) {
        // an unknown flag ends the parse: in process it throws, as the bin exits with a usage error
        const code = await bardoIn(dir, ...args).then(
          (r) => r.code,
          () => -1,
        );
        expect(code, args.join(" ")).not.toBe(0);
      }
      expect(await log()).toBe(before);
      const r = await bardoIn(
        dir,
        "condition",
        "wren",
        "add",
        "tired",
        "--gm-reply",
      );
      expect(r.code).toBe(0);
      expect(r.stdout).toMatch(/^GM VIEW \(spoilers\)/);
      expect((await bardoIn(dir, "history")).stdout).toMatch(
        /condition: Wren is now tired/,
      );
    },
    60_000 * SLOW,
  );
});

describe("profile has no secret form (review m11 P2-3)", () => {
  it(
    "--gm on a change is refused with the hint and changes nothing; --gm-reply is the GM's reply",
    async () => {
      const dir = copyExample();
      made.push(join(dir, ".."));
      const files = () =>
        ["characters/wren.md", "npcs/hollis.md"].map((f) =>
          readFileSync(join(dir, f), "utf8"),
        );
      const log = () => bardoBin(dir, ["history", "-n", "100", "--gm"]).stdout;
      const [before, history] = [files(), log()];
      for (const args of [
        ["profile", "wren", "--motive", "Secretly serves the cult", "--gm"],
        ["profile", "hollis", "--fear", "The cult", "--gm"],
        ["profile", "wren", "--clear", "motive", "--gm"],
      ]) {
        const r = bardoBin(dir, [...args, "--json"]);
        expect(r.code, args.join(" ")).toBe(EXIT_CODES.usage);
        const error = (r.json?.error ?? {}) as {
          code?: string;
          message?: string;
        };
        expect(error.code).toBe("USAGE");
        expect(error.message, args.join(" ")).toContain(GM_REPLY_HINT);
        expect(bardoBin(dir, args).stderr).toContain("use --gm-reply");
      }
      expect(files()).toEqual(before);
      expect(log()).toBe(history);
      const r = bardoBin(dir, [
        "profile",
        "hollis",
        "--fear",
        "The cult",
        "--gm-reply",
      ]);
      expect(r.code).toBe(0);
      expect(r.stdout).toMatch(/^GM VIEW \(spoilers\)/);
      expect(r.stdout).toContain("fear: The cult");
      expect(bardoBin(dir, ["profile", "hollis"]).code).not.toBe(0);
      expect(bardoBin(dir, ["profile", "hollis", "--gm"]).stdout).toContain(
        "fear: The cult",
      );
      expect(takesGmReply(command, ["bardo", "profile"])).toBe(true);
    },
    60_000 * SLOW,
  );
});

describe("known issues C and D (M10b leftovers)", () => {
  it(
    "C: an old --gm on a change with no secret form points to --gm-reply",
    () => {
      const dir = copyExample();
      made.push(join(dir, ".."));
      for (const args of [
        ["time", "advance", "1m", "--gm"],
        ["move", "wren", "--to", "square", "--gm"],
        ["counter", "wren", "hp", "-1", "--gm"],
        ["fight", "turn", "--gm"],
      ]) {
        const r = bardoBin(dir, [...args, "--json"]);
        expect(r.code, args.join(" ")).toBe(EXIT_CODES.usage);
        const error = (r.json?.error ?? {}) as {
          code?: string;
          message?: string;
        };
        expect(error.code).toBe("USAGE");
        expect(error.message, args.join(" ")).toContain(GM_REPLY_HINT);
        expect(bardoBin(dir, args).stderr).toContain("use --gm-reply");
      }
      // a command without --gm-reply gets no such hint, and one with a secret --gm takes it
      const add = bardoBin(dir, ["add", "npc", "Ula", "--gm", "--json"]);
      expect(add.stdout).not.toContain("--gm-reply");
      expect(usageMessage([], true)).not.toContain("--gm-reply");
      expect(takesGmReply(command, ["bardo", "time", "advance"])).toBe(true);
      expect(takesGmReply(command, ["bardo", "add"])).toBe(false);
    },
    60_000 * SLOW,
  );
  it("D: the guide's command table shows --gm and --gm-reply on a command exactly when it takes them", () => {
    const commands = walked();
    const names = new Set(commands.keys());
    const seen = new Map<string, { gm: boolean; reply: boolean }>();
    for (const line of guideAll("X", MODULE_IDS).split("\n")) {
      if (!line.startsWith("| `bardo ")) continue;
      const cell = line.slice(0, line.indexOf("` | ") + 1);
      for (const [, found] of cell.matchAll(/`(bardo [^`]+)`/g)) {
        const span = found ?? "";
        let key = "";
        let path = "";
        for (const word of span.split(" ").slice(1)) {
          const w = word.match(/^[a-z][a-z-]*/)?.[0];
          if (w === undefined) break;
          path = path ? `${path} ${w}` : w;
          if (names.has(path)) key = path;
          if (w !== word) break;
        }
        expect(key, span).not.toBe("");
        const was = seen.get(key) ?? { gm: false, reply: false };
        seen.set(key, {
          gm: was.gm || /--gm(?![-\w])/.test(span),
          reply: was.reply || span.includes("--gm-reply"),
        });
      }
    }
    const wrong: string[] = [];
    for (const [key, shown] of seen) {
      const flags = commands.get(key) ?? new Map<string, string>();
      if (shown.gm !== flags.has("gm")) wrong.push(`${key}: --gm`);
      if (shown.reply !== flags.has("gm-reply"))
        wrong.push(`${key}: --gm-reply`);
    }
    const rowFor = (key: string) =>
      seen.has(key) ||
      seen.has(`${key} list`) ||
      (key.endsWith(" list") && seen.has(key.slice(0, -5)));
    for (const [key, flags] of commands)
      if ((flags.has("gm") || flags.has("gm-reply")) && !rowFor(key))
        wrong.push(`${key}: no row`);
    expect(wrong).toEqual([]);
  });
});
