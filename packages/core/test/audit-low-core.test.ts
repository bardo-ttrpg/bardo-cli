// The 2026-12 audit's low secrecy findings in core.
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { lineWords } from "../src/safety/limits.ts";
import { stripGmOnly } from "../src/secrets.ts";
import { isGmTableText } from "../src/tables/table.ts";
import { makeLens } from "../src/views/lens.ts";
import { recoverProtected, skippedProtection } from "../src/views/recover.ts";

describe("a fence inside a GM-only section (audit, low)", () => {
  it.each([
    ["a list item", "## GM only\n- ```\n  # key\n  ```\nthe cellar key"],
    [
      "a quote",
      "## GM only\n> ```\n> x\n> ```\n```\n# key\n```\nthe cellar key",
    ],
  ])("in %s does not end the section", (_, text) => {
    expect(stripGmOnly(`visible\n\n${text}`)).not.toContain("cellar");
  });
});

describe("a broken file still hides (audit, low)", () => {
  const head = (...lines: string[]) => `---\n${lines.join("\n")}\n---\n`;
  it.each([
    [
      "past 400 header lines",
      head(
        ...Array.from({ length: 500 }, (_, i) => `x${i}: 1`),
        "secret:",
        '  a: "zqsecret"',
      ),
    ],
    [
      "after a comment in the block",
      head("secret:", "# why", '  a: "zqsecret"'),
    ],
    ["written inline", head('secret: "zqsecret"')],
    [
      "as a block list of aliases",
      head('shown_as: "x"', "aliases:", "  - zqsecret"),
    ],
    [
      "as an unindented list of aliases",
      head('shown_as: "x"', "aliases:", "- zqsecret"),
    ],
  ])("a value %s", (_, text) => {
    expect(JSON.stringify(recoverProtected(text))).toContain("zqsecret");
  });
  it.each([[' name: "Zq"'], [' shown_as: "x"'], [" secret:"]])(
    "an indented %s line is not read as certain",
    (line) => {
      expect(skippedProtection(head("bardo: npc", line))).toBeNull();
    },
  );
  it("a broken GM-only table with a commented gm line is GM-only", () => {
    expect(isGmTableText("---\ngm: true # secret\nbad\n---\n")).toBe(true);
    expect(isGmTableText("---\nbardo: table\ngm: true\n- a\n")).toBe(true);
  });
  it("reads a hostile broken header without stalling", () => {
    const tail = "\t".repeat(100_000);
    expect(isGmTableText(`gm:true\t#${tail}\rx`)).toBe(true);
  }, 2_000);
});

describe("a line matches singular and plural (audit, low)", () => {
  it.each([
    ["horse", "horses"],
    ["snake", "snakes"],
    ["box", "boxes"],
    ["spider", "spiders"],
  ])("%s and %s", (one, many) => {
    const words = (text: string) => lineWords({ id: 1, kind: "line", text });
    expect(words(one)).toEqual(words(many));
  });
});

describe("a hidden name or secret wrapped in prose (audit, low)", () => {
  const { header, body } = parseEntityFile(
    '---\nbardo: npc\nid: a\nname: "Sister Ide"\nshown_as: "a pilgrim"\nsecret:\n  carries: "the cellar key"\n---\n',
  );
  if (!header) throw new Error("no header");
  const lens = makeLens(
    { kind: "party" },
    {
      config: { ...defaultConfig("T"), party: [] },
      entities: new Map([["a", { path: "npcs/a.md", header, body }]]),
      claims: [],
    },
  );
  it.each([
    ["sister\nide waits", /ide/],
    ["she holds the cellar  key now", /cellar/],
    ["she holds the cellar\nkey now", /cellar/],
  ])("%j", (text, hidden) => {
    expect(lens.redact(text)).not.toMatch(hidden);
  });
});
