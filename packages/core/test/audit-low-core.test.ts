// The 2026-12 audit's low secrecy findings in core.
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { recapChecker } from "../src/commands/recap.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { lineWarnings } from "../src/safety/limits.ts";
import { stripGmOnly } from "../src/secrets.ts";
import { isGmTableText } from "../src/tables/table.ts";
import { makeLens } from "../src/views/lens.ts";
import { recoverProtected, skippedProtection } from "../src/views/recover.ts";
import { vetNarration } from "../src/views/vet.ts";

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
  });
});

describe("a line matches singular and plural (audit, low)", () => {
  const warned = (line: string, text: string) =>
    lineWarnings(
      [{ id: 1, kind: "line", text: line }],
      [{ what: "x", text }],
    ).map((w) => w.message);
  it.each([
    ["horse", "horses"],
    ["snake", "snakes"],
    ["box", "boxes"],
    ["glass", "glasses"],
    ["spider", "spiders"],
    ["torture", "tortures"],
  ])("%s and %s, naming the line's own word", (one, many) => {
    expect(warned(one, many).join()).toContain(`“${one}”`);
    expect(warned(many, one).join()).toContain(`“${many}”`);
  });
  it.each([
    ["care", "car"],
    ["plane", "plan"],
    ["rape", "rap"],
    ["hate", "hat"],
    ["pine", "pin"],
    ["bare", "bar"],
  ])("%s and %s stay apart", (one, other) => {
    for (const word of [one, `${one}s`]) {
      expect(warned(word, other)).toEqual([]);
      expect(warned(other, word)).toEqual([]);
    }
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

describe("an apostrophe lookalike in prose", () => {
  const npc = (id: string, name: string) => {
    const { header, body } = parseEntityFile(
      `---\nbardo: npc\nid: ${id}\nname: "${name}"\nshown_as: "a pilgrim"\n---\n`,
    );
    if (!header) throw new Error("no header");
    return [id, { path: `npcs/${id}.md`, header, body }] as const;
  };
  const entities = new Map([npc("a", "Mara"), npc("b", "O'Shea")]);
  const lens = makeLens(
    { kind: "party" },
    {
      config: { ...defaultConfig("T"), party: [] },
      entities,
      claims: [],
    },
  );
  // quotes, primes, modifier letters and accents drawn like an apostrophe
  const marks = [
    0x2019, 0x2018, 0x2bc, 0x2bb, 0x2b9, 0x2032, 0xff07, 0x60, 0xb4, 0x2ca,
    0x2cb, 0x2be, 0x2bf, 0x2ee, 0x55a, 0x7f4,
  ].map((c) => String.fromCodePoint(c));
  it.each(marks.flatMap((m) => [`Mara${m}s boat`, `O${m}Shea waits`]))(
    "%j is redacted and vetted",
    (text) => {
      expect(lens.redact(text)).not.toMatch(/Mara|Shea/);
      expect(vetNarration(text, lens, entities)).not.toEqual([]);
      const check = recapChecker(
        { terms: [], unmet: ["Mara", "O'Shea"], prose: [], party: [] },
        null,
      );
      expect(check(text)).not.toBeNull();
    },
  );
});

describe("a lines warning for a word holding a modifier letter", () => {
  it.each(["ʿAd", "ʾAb"])("two letters and the mark: %j", (word) => {
    expect(
      lineWarnings(
        [{ id: 1, kind: "line", text: word }],
        [{ what: "record", text: `they met ${word}` }],
      ),
    ).toHaveLength(1);
  });

  it.each(["Baʿal", "Baʾal", "Baˊal"])("%j", (word) => {
    expect(
      lineWarnings(
        [{ id: 1, kind: "line", text: word }],
        [{ what: "record", text: `they met ${word}` }],
      ),
    ).toHaveLength(1);
  });
});
