import { execFileSync } from "node:child_process";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkUndoBlob } from "../../core/src/commands/undo.ts";
import { sha256Hex } from "../../core/src/hash.ts";

// Node 24.18's JSON.parse (V8 13.6) misreads a key after an earlier parse of a key at the same
// place that ends in a backslash (`{"a":1,"\\":2}` then `{"a":1,"\"":2}` gives the key `\`);
// Node 24.24 and 26.13.1 read it right (issue #170). A child process is asked, so this one never
// parses the key that sets the misread off; it answers the char code of the key it read (34 is `"`)
const misreadsKeys =
  execFileSync(
    process.execPath,
    [
      "-e",
      "const k = (c) => JSON.stringify({ a: 1, [String.fromCharCode(c)]: 2 });" +
        "JSON.parse(k(92));" +
        "process.stdout.write(String(Object.keys(JSON.parse(k(34)))[1].charCodeAt(0)));",
    ],
    { encoding: "utf8" },
  ) !== "34";
const [major = 0, minor = 0, patch = 0] = process.versions.node
  .split(".")
  .map(Number);
const fixedNode =
  (major === 24 && minor >= 24) ||
  (major === 26 && (minor > 13 || (minor === 13 && patch >= 1))) ||
  major > 26;

describe("the JSON.parse key misread of issue #170", () => {
  it.runIf(fixedNode)("is not found on a Node that fixed it", () => {
    expect(misreadsKeys).toBe(false);
  });
});

describe("checkUndoBlob keeps what it was given (property, issue #170)", () => {
  const h = sha256Hex("x");

  it("is byte-identical to its input for any extra keys and any order", () => {
    const known = new Set(["v", "seq", "files", "state", "path", "before"]);
    // keys holding a backslash, nested ones included, are left out only where the running Node
    // still misreads them (issue #170, above)
    const extras = fc.array(
      fc
        .tuple(
          fc
            .string({ minLength: 1, maxLength: 6 })
            .filter((k) => !known.has(k) && k !== "after"),
          fc.jsonValue(),
        )
        .filter(
          ([k, v]) => !misreadsKeys || !JSON.stringify([k, v]).includes("\\\\"),
        ),
      { maxLength: 3 },
    );
    fc.assert(
      fc.property(
        extras,
        extras,
        extras,
        fc.boolean(),
        fc.boolean(),
        (top, file, st, topFirst, fileFirst) => {
          const mix = <T>(own: T[], more: T[], first: boolean) =>
            first ? [...more, ...own] : [...own, ...more];
          const fileEntries = mix(
            [
              ["path", "sessions/2026-01-01.md"],
              ["before", null],
              ["after", h],
            ] as [string, unknown][],
            file,
            fileFirst,
          );
          const stateEntries = mix(
            [
              ["before", { clock: 5 }],
              ["after", h],
            ] as [string, unknown][],
            st,
            fileFirst,
          );
          const entries = mix(
            [
              ["v", 1],
              ["seq", 3],
              ["files", [Object.fromEntries(fileEntries)]],
              ["state", Object.fromEntries(stateEntries)],
            ] as [string, unknown][],
            top,
            topFirst,
          );
          const text = JSON.stringify(Object.fromEntries(entries));
          expect(JSON.stringify(checkUndoBlob(JSON.parse(text)))).toBe(text);
        },
      ),
    );
  });
});
