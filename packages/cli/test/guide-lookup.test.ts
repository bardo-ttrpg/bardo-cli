// Issue #206: one error code's line.
import { ERROR_CODES, MODULE_IDS } from "@bardo/core";
import { afterAll, describe, expect, it } from "vitest";
import { guideTopic } from "../src/templates/guide.ts";
import { bardoBin, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const dirs: string[] = [];
const example = () => {
  const dir = copyExample();
  dirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const d of dirs) cleanup(d);
});

describe("bardo guide errors <CODE>", () => {
  it("prints that code's line alone", () => {
    const dir = example();
    const r = bardoBin(dir, ["guide", "errors", "PAUSED"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("`PAUSED` (exit 2): ");
    expect(r.stdout).toContain(ERROR_CODES.PAUSED[1]);
    expect(r.stdout).not.toContain("PAUSED_OR");
    for (const code of Object.keys(ERROR_CODES).filter((c) => c !== "PAUSED"))
      expect(r.stdout, code).not.toContain(`\`${code}\``);
    expect(r.stdout.length).toBeLessThan(400);
  });
  it(
    "matches the table's line for every code",
    () => {
      const table = guideTopic("errors", MODULE_IDS) ?? "";
      for (const [code, [, text]] of Object.entries(ERROR_CODES)) {
        const r = bardoBin(example(), ["guide", "errors", code]);
        expect(r.code, code).toBe(0);
        expect(r.stdout, code).toContain(text);
        expect(table, code).toContain(text.replace(/\|/g, "\\|"));
      }
    },
    120_000 * SLOW,
  );
  it("refuses a code Bardo has none of, and a code on another topic", () => {
    const dir = example();
    const none = bardoBin(dir, ["guide", "errors", "NOPE", "--json"]);
    expect(none.code).toBe(1);
    expect(((none.json?.error ?? {}) as { code?: string }).code).toBe("USAGE");
    const other = bardoBin(dir, ["guide", "rolls", "PAUSED"]);
    expect(other.code).toBe(1);
    expect(other.stderr).toContain("bardo guide errors <CODE>");
  });
});
