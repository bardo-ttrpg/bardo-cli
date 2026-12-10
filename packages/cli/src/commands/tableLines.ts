import {
  gmLoggedTables,
  type PickView,
  parseTableFile,
  type TableFiles,
} from "@bardo/core";
import { Effect } from "effect";
import type { Store } from "../store.ts";
/** Every file under tables/, read and parsed, by the id its name gives, marked when the log made it with --gm. */
export const tableFiles = (store: Store) =>
  Effect.gen(function* () {
    const gm = gmLoggedTables((yield* store.logs).events.lines);
    const files = new Map<
      string,
      {
        text: string;
        parse: ReturnType<typeof parseTableFile>;
        gmLogged: boolean;
      }
    >();
    for (const name of yield* store.listMarkdown("tables")) {
      const id = name.slice(0, -".md".length);
      const text = yield* store.read(`tables/${name}`);
      if (text !== null)
        files.set(id, {
          text,
          parse: parseTableFile(text),
          gmLogged: gm.has(id),
        });
    }
    return files satisfies TableFiles;
  });

export const pickLines = (p: PickView, depth = 0): string[] => [
  `${"  ".repeat(depth)}${p.pickRoll}: ${p.tableId} ${p.pickTotal} → ${p.pickText}`,
  ...p.pickNested.flatMap((n) => pickLines(n, depth + 1)),
];
