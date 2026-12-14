import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readme } from "../src/templates/guide.ts";

describe("a new campaign's README", () => {
  it("tells a player in plain words how to start", () => {
    const text = readme("The Lost Bell");
    expect(text).toContain(
      "Open this folder with your AI coding agent and ask it to run the game.",
    );
    expect(text).not.toMatch(/\bthe GM\b|per entity|Do not edit/);
  });

  it("is the README the example campaign ships", () => {
    const example = readFileSync(
      new URL("../../../examples/the-salt-road/README.md", import.meta.url),
      "utf8",
    );
    expect(example).toBe(readme("The Salt Road"));
  });
});
