import { PROFILE_FIELDS } from "@bardo/core";
import { takesGmReply } from "./usage.ts";

/** One value the GM typed, and the argument or flag it was typed for (`<who>`, `--secret`). */
interface Typed {
  readonly label: string;
  readonly value: string;
}

/**
 * What was typed on the command line: each value with its argument; whether the command's
 * --gm-reply gives the GM's whole refusal; and the names of the CLI's commands, which a hint
 * names whatever was typed.
 */
export interface Invocation {
  readonly typed: readonly Typed[];
  readonly gmReply: boolean;
  readonly commands: ReadonlySet<string>;
  /** The command typed after `bardo`, without its arguments. */
  readonly command: string;
}

/**
 * The commands whose --gm-reply is still read through the party's lens, in a refusal at least
 * (test/errors-typed-68.test.ts checks each against what it replies): their refusal cannot point to
 * --gm-reply for the whole reply.
 */
const LENSED_GM_REPLY: ReadonlySet<string> = new Set([
  "learn",
  "record",
  "tell",
  "distrust",
  "puzzle reveal",
  "puzzle hint add",
  "puzzle attempt",
  "puzzle solve",
]);

/**
 * The commands whose --gm-reply is lensed in their read form only: a change replies with what was
 * typed under --gm-reply. Each lists the arguments and flags that make a command a change.
 */
const LENSED_WHEN_READING: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["bond", new Set(["<attitude>", "--note", "--clear-note"])],
  ["profile", new Set([...PROFILE_FIELDS.map((f) => `--${f}`), "--clear"])],
]);

interface FlagDoc {
  readonly name: string;
  readonly aliases: readonly string[];
  readonly type: string;
}
interface Node {
  readonly name: string;
  buildHelpDoc(path: string[]): {
    readonly flags: readonly FlagDoc[];
    readonly args?: readonly {
      readonly name: string;
      readonly variadic: boolean;
    }[];
  };
  readonly subcommands: readonly { readonly commands: readonly Node[] }[];
}

const children = (node: Node) => node.subcommands.flatMap((g) => g.commands);
const names = (node: Node): string[] =>
  children(node).flatMap((c) => [c.name, ...names(c)]);
const ordinal = (n: number) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

// As effect/cli's lexer reads them: a negative number is a value, not a flag.
const NUMBER = /^-(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const BOOLEAN = new Set([
  "true",
  "yes",
  "on",
  "1",
  "y",
  "false",
  "no",
  "off",
  "0",
  "n",
]);

/**
 * The values of `argv` and what each was typed for, read as effect/cli reads them (`--flag value`,
 * `--flag=value`, a boolean flag that takes a value only when it is a boolean word, `--` ending the
 * flags). It names arguments only, for a refusal's wording: the parser has already accepted argv.
 */
export function invocationOf(
  root: unknown,
  argv: readonly string[],
): Invocation {
  let node = root as Node;
  const path = [node.name];
  const flags: FlagDoc[] = [...node.buildHelpDoc([]).flags];
  const typed: Typed[] = [];
  const given = new Set<string>();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? "";
    if (a === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("-") && a.length > 1 && !NUMBER.test(a)) {
      const eq = a.indexOf("=");
      const raw = eq === -1 ? a : a.slice(0, eq);
      const flag = flags.find(
        (f) => `--${f.name}` === raw || f.aliases.includes(raw),
      );
      const label = flag === undefined ? raw : `--${flag.name}`;
      given.add(label);
      if (flag?.type === "boolean") {
        const next = argv[i + 1] ?? "";
        if (eq === -1 && BOOLEAN.has(next)) i++;
      } else if (eq !== -1) typed.push({ label, value: a.slice(eq + 1) });
      else if (i + 1 < argv.length)
        typed.push({ label, value: argv[++i] ?? "" });
      continue;
    }
    const sub =
      positional.length === 0
        ? children(node).find((c) => c.name === a)
        : undefined;
    if (sub !== undefined) {
      node = sub;
      path.push(sub.name);
      flags.push(...sub.buildHelpDoc(path.slice(1)).flags);
      continue;
    }
    positional.push(a);
  }
  const args = node.buildHelpDoc(path.slice(1)).args ?? [];
  positional.forEach((value, n) => {
    const arg = args[Math.min(n, args.length - 1)];
    const label =
      arg === undefined || (n >= args.length && !arg.variadic)
        ? `argument ${n + 1}`
        : `<${arg.name}>`;
    given.add(label);
    typed.push({ label, value });
  });
  const command = path.slice(1).join(" ");
  const changes = LENSED_WHEN_READING.get(command);
  // several values for one argument: the reply says which (`<ids>, 2nd`), as the GM typed them
  const count = new Map<string, number>();
  for (const t of typed) count.set(t.label, (count.get(t.label) ?? 0) + 1);
  const seen = new Map<string, number>();
  const numbered = typed.map(({ label, value }) => {
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    return {
      label: (count.get(label) ?? 0) > 1 ? `${label}, ${ordinal(n)}` : label,
      value,
    };
  });
  return {
    typed: numbered,
    gmReply:
      takesGmReply(root, path) &&
      !LENSED_GM_REPLY.has(command) &&
      !(changes !== undefined && ![...changes].some((c) => given.has(c))),
    commands: new Set(names(root as Node)),
    command,
  };
}
