// Every command path of the real command tree and its flags: gm-flags.test.ts checks GM_FLAGS
// (src/templates/gmFlags.ts) against it, and view-coverage.test.ts derives the read commands from GM_FLAGS.
import { command } from "../src/commands.ts";

interface Node {
  buildHelpDoc(path: string[]): {
    flags: { name: string; description: unknown }[];
  };
  subcommands: { commands: (Node & { name: string })[] }[];
}

const described = (d: unknown) => JSON.stringify(d ?? "");

export const walked = () => {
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
