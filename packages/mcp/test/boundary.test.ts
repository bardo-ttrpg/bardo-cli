// The server takes the CLI's code by package name (its exports), never by a path into its folder.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

it("imports no other package by relative path", () => {
  const found = readdirSync(SRC, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".ts"))
    .flatMap((f) =>
      [
        ...readFileSync(SRC + f, "utf8").matchAll(
          /["']\.\.\/\.\.\/[^"']*["']/g,
        ),
      ].map((m) => `${f}: ${m[0]}`),
    );
  expect(found).toEqual([]);
});
