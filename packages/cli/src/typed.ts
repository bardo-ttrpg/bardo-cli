import { takesGmReply } from "./usage.ts";

/** One value the GM typed, and the argument or flag it was typed for (`<who>`, `--secret`). */
export interface Typed {
  readonly label: string;
  readonly value: string;
}

/** What was typed on the command line: each value with its argument; whether the command takes --gm-reply, and whether --gm or --gm-reply was typed. */
export interface Invocation {
  readonly typed: readonly Typed[];
  readonly gmReply: boolean;
  readonly gm: boolean;
}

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

// As effect/cli's lexer reads them: a negative number is a value, not a flag.
const NUMBER = /^-(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const TRUE = new Set(["true", "yes", "on", "1", "y"]);
const FALSE = new Set(["false", "no", "off", "0", "n"]);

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
  const positional: string[] = [];
  let gm = false;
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
      if (flag?.type === "boolean") {
        const next = argv[i + 1] ?? "";
        const word =
          eq === -1
            ? TRUE.has(next) || FALSE.has(next)
              ? argv[++i]
              : ""
            : a.slice(eq + 1);
        if (label === "--gm" || label === "--gm-reply")
          gm = !FALSE.has(word ?? "");
      } else if (eq !== -1) typed.push({ label, value: a.slice(eq + 1) });
      else if (i + 1 < argv.length)
        typed.push({ label, value: argv[++i] ?? "" });
      continue;
    }
    const sub =
      positional.length === 0
        ? node.subcommands.flatMap((g) => g.commands).find((c) => c.name === a)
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
    typed.push({
      label:
        arg === undefined || (n >= args.length && !arg.variadic)
          ? `argument ${n + 1}`
          : `<${arg.name}>`,
      value,
    });
  });
  return { typed, gmReply: takesGmReply(root, path), gm };
}
