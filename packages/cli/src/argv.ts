// Reading --json before the parser runs, so even a usage error can be a JSON envelope. This
// mirrors how effect/cli reads a Boolean flag: `--json`, `--json=<v>`, `--json <v>` when <v> is
// a boolean literal, and `--no-json`; the last one wins, and nothing after `--` is a flag.
const TRUE = new Set(["true", "yes", "on", "1", "y"]);
const FALSE = new Set(["false", "no", "off", "0", "n"]);

export function jsonMode(argv: readonly string[]): boolean {
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === undefined || a === "--") break;
    if (a === "--no-json") json = false;
    else if (a.startsWith("--json=")) json = !FALSE.has(a.slice(7));
    else if (a === "--json") {
      const next = argv[i + 1];
      if (next !== undefined && (TRUE.has(next) || FALSE.has(next))) {
        json = TRUE.has(next);
        i++;
      } else json = true;
    }
  }
  return json;
}

// flags whose values may start with a minus sign, which effect/cli reads as a flag unless `=` joins them
const SIGNED = new Set(["--band", "--modifiers", "--mod", "--faces"]);

/** `--band -6:miss` as `--band=-6:miss`; nothing after `--` changes. */
export function joinSigned(argv: readonly string[]): string[] {
  const out: string[] = [];
  const end = argv.indexOf("--");
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? "";
    const next = argv[i + 1] ?? "";
    if ((end === -1 || i < end) && SIGNED.has(a) && /^-\d/.test(next)) {
      out.push(`${a}=${next}`);
      i++;
    } else out.push(a);
  }
  return out;
}
