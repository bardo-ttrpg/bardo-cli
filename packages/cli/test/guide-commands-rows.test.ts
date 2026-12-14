import { MODULE_IDS } from "@bardo/core";
import { expect, it } from "vitest";
import { guideTopic } from "../src/templates/guide.ts";
import { walked } from "./command-tree.ts";

const group = (key: string) => key.replace(/ list$/, "");

it("the commands topic shows every flag of every command, and no flag a command lacks", () => {
  const commands = walked();
  const names = new Set(commands.keys());
  const shown = new Map<string, Set<string>>();
  const rows = (guideTopic("commands", MODULE_IDS) ?? "")
    .split("\n")
    .filter((l) => l.startsWith("| `bardo "));
  for (const line of rows) {
    const cell = line.split(" | ")[0] ?? "";
    let keys: string[] = [];
    for (const [, span = ""] of cell.matchAll(/`([^`]+)`/g)) {
      if (span.startsWith("bardo ")) {
        let paths = [""];
        keys = [];
        for (const word of span.split(" ").slice(1)) {
          const alternatives = word.split(/\\?\|/);
          const next: string[] = [];
          for (const p of paths)
            for (const a of alternatives) {
              const w = a.match(/^[a-z][a-z-]*$/)?.[0];
              if (w !== undefined) next.push(p ? `${p} ${w}` : w);
            }
          if (next.length === 0) break;
          paths = next;
          const known = paths.filter((p) => names.has(p));
          if (known.length > 0) keys = known;
          if (alternatives.some((a) => !/^[a-z][a-z-]*$/.test(a))) break;
        }
        expect(keys, span).not.toEqual([]);
      }
      for (const key of keys) {
        const set = shown.get(group(key)) ?? new Set<string>();
        for (const [, f = ""] of span.matchAll(/--([a-z][a-z-]*)/g)) set.add(f);
        shown.set(group(key), set);
      }
    }
  }
  const real = new Map<string, Set<string>>();
  // play is the player's command: the agent's guide does not list it
  for (const [key, flags] of commands)
    if (key !== "" && key !== "play")
      real.set(
        group(key),
        new Set([...(real.get(group(key)) ?? []), ...flags.keys()]),
      );
  const wrong: string[] = [];
  for (const [key, flags] of real) {
    const s = shown.get(key) ?? new Set<string>();
    const missing = [...flags].filter((f) => !s.has(f));
    const extra = [...s].filter((f) => !flags.has(f));
    if (missing.length || extra.length)
      wrong.push(`${key}: missing [${missing}] extra [${extra}]`);
  }
  expect(wrong).toEqual([]);
});
