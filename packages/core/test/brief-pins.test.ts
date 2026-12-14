// What the brief's cap, its text and search's terms, ranking and snippets pin, called in process.
import { describe, expect, it } from "vitest";
import {
  type BriefSection,
  briefText,
  composeBrief,
  type SearchDoc,
  type SearchKind,
  search,
  searchTerms,
  wordCount,
} from "../src/commands/brief.ts";

const sec = (
  title: string,
  priority: number,
  lines: string[],
): BriefSection => ({ title, priority, lines });

describe("wordCount", () => {
  it("counts runs of words, however they are spaced", () => {
    expect(wordCount("")).toBe(0);
    expect(wordCount("   ")).toBe(0);
    expect(wordCount("  one  two\tthree\nfour ")).toBe(4);
    expect(wordCount("solo")).toBe(1);
  });
});

describe("composeBrief pins", () => {
  it("keeps a line that fills the cap exactly, and leaves out the one past it", () => {
    const b = composeBrief("party", [sec("a", 1, ["x y", "z", "w"])], 3);
    expect(b.briefSections).toEqual([
      { briefSection: "a", briefLines: ["x y", "z"] },
    ]);
    expect(b.briefWords).toBe(3);
    expect(b.omittedLines).toBe(1);
  });
  it("starts with nothing left out, and leaves out every line after the first that does not fit", () => {
    const b = composeBrief("party", [sec("a", 1, ["x y z", "q", "r"])], 2);
    // "q" would fit, but the section's later lines never come before its earlier ones
    expect(b.briefSections).toEqual([]);
    expect(b.omittedLines).toBe(3);
    const fit = composeBrief("party", [sec("a", 1, ["x", "y"])], 5);
    expect(fit.omittedLines).toBe(0);
    expect(fit.briefSections[0]?.briefLines).toEqual(["x", "y"]);
  });
  it("lets the next section use what is left, and drops a section none of whose lines fit", () => {
    const b = composeBrief(
      "party",
      [sec("long", 2, ["a b c d e f"]), sec("short", 3, ["g h"])],
      4,
    );
    expect(b.briefSections.map((s) => s.briefSection)).toEqual(["short"]);
    expect(b.omittedLines).toBe(1);
  });
  it("orders by priority, leaves out empty sections, and never changes what it was given", () => {
    const input = [
      sec("c", 3, ["three"]),
      sec("empty", 0, []),
      sec("a", 1, ["one"]),
      sec("b", 2, ["two"]),
    ];
    const before = input.map((s) => s.title);
    const b = composeBrief("gm", input, 100);
    expect(b.briefSections.map((s) => s.briefSection)).toEqual(["a", "b", "c"]);
    expect(input.map((s) => s.title)).toEqual(before);
    expect(b.view).toBe("gm");
    expect(b.wordCap).toBe(100);
  });
  it("keeps a limits section whole past the cap, and its words count against the rest", () => {
    const b = composeBrief(
      "party",
      [sec("limits", 0, ["one two three four"]), sec("more", 1, ["x"])],
      4,
    );
    expect(b.briefSections.map((s) => s.briefSection)).toEqual(["limits"]);
    expect(b.briefWords).toBe(4);
    expect(b.omittedLines).toBe(1);
  });
});

describe("briefText", () => {
  it("prints each section as a heading and bullets, with a blank line between", () => {
    const b = composeBrief(
      "party",
      [sec("A", 1, ["one", "two"]), sec("B", 2, ["three"])],
      100,
    );
    expect(briefText(b)).toBe("## A\n- one\n- two\n\n## B\n- three");
  });
  it("is empty for an empty brief", () => {
    expect(briefText(composeBrief("party", [], 100))).toBe("");
  });
  it("says how many lines it left out, in the singular and the plural", () => {
    const one = composeBrief("party", [sec("A", 1, ["a", "b b b"])], 1);
    expect(briefText(one)).toBe(
      "## A\n- a\n\n(1 line left out to keep it near 1 words: bardo brief --long, or bardo search <words>.)",
    );
    const two = composeBrief("party", [sec("A", 1, ["a", "b b", "c c"])], 1);
    expect(briefText(two)).toContain("(2 lines left out to keep it near 1");
    const none = composeBrief("party", [sec("A", 1, ["a"])], 5);
    expect(briefText(none)).not.toContain("left out");
  });
  it("shows only the note when every line was left out", () => {
    const b = composeBrief("party", [sec("A", 1, ["a b c"])], 1);
    expect(briefText(b)).toBe(
      "(1 line left out to keep it near 1 words: bardo brief --long, or bardo search <words>.)",
    );
  });
});

describe("searchTerms", () => {
  it("folds case and accents, splits on anything but letters and digits, and drops repeats", () => {
    expect(searchTerms("Zoë  ZOE, o'clock 7th-floor")).toEqual([
      "zoe",
      "o",
      "clock",
      "7th",
      "floor",
    ]);
    expect(searchTerms("   !? ")).toEqual([]);
  });
  it("keeps the first eight words only", () => {
    expect(searchTerms("a b c d e f g h i j")).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
      "f",
      "g",
      "h",
    ]);
    // repeats count toward the eight before they are dropped
    expect(searchTerms("a a a a a a a a b")).toEqual(["a"]);
  });
});

const d = (
  kind: SearchKind,
  title: string,
  text: string,
  id?: string,
): SearchDoc =>
  id === undefined ? { kind, title, text } : { kind, id, title, text };

describe("search pins", () => {
  it("finds a doc whose title and text each hold the word once", () => {
    const hits = search([d("entity", "bell", "a bell")], "bell");
    expect(hits).toHaveLength(1);
    expect(hits[0]?.hitMatched).toBe("name ×1, text ×1");
  });
  it("says only what matched: the name, or the text", () => {
    const [a] = search([d("entity", "bell", "rope")], "bell");
    expect(a?.hitMatched).toBe("name ×1");
    const [b] = search([d("entity", "rope", "bell bell")], "bell");
    expect(b?.hitMatched).toBe("text ×2");
  });
  it("counts the matches of every term together", () => {
    const [h] = search([d("entity", "red bell", "red red bell")], "red bell");
    expect(h?.hitMatched).toBe("name ×2, text ×3");
  });
  it("finds no doc when a term is missing from one that holds the others", () => {
    expect(search([d("entity", "red", "red red")], "red bell")).toEqual([]);
  });
  it("breaks a tie by kind, in the order of SEARCH_KINDS, whatever the order given", () => {
    const docs = [
      d("clock", "bell", "", "k"),
      d("quest", "bell", "", "q"),
      d("entity", "bell", "", "e"),
    ];
    expect(search(docs, "bell").map((h) => h.id)).toEqual(["e", "q", "k"]);
  });
  it("breaks a tie of kind by the order given", () => {
    const docs = [
      d("quest", "bell", "", "a"),
      d("quest", "bell", "", "b"),
      d("quest", "bell", "", "c"),
    ];
    expect(search(docs, "bell").map((h) => h.id)).toEqual(["a", "b", "c"]);
  });
  it("puts a text count before kind, and a title count before a text count", () => {
    const docs = [
      d("clock", "x", "bell", "one"),
      d("rule", "x", "bell bell", "two"),
      d("session", "bell", "", "three"),
    ];
    expect(search(docs, "bell").map((h) => h.id)).toEqual([
      "three",
      "two",
      "one",
    ]);
  });
  it("leaves the id out of a hit whose doc has none, and keeps the title as it was written", () => {
    const [h] = search([d("entity", "Old Bell", "x bell")], "bell");
    expect(h).toBeDefined();
    expect(h).not.toHaveProperty("id");
    expect(h?.hitTitle).toBe("Old Bell");
    expect(h?.kind).toBe("entity");
    const [g] = search([d("entity", "Old Bell", "x", "")], "bell");
    expect(g).toHaveProperty("id", "");
  });
  it("limits to at least one, at most fifty, ten when not told", () => {
    const docs = Array.from({ length: 60 }, (_, i) =>
      d("entity", "bell", "", `e${i}`),
    );
    expect(search(docs, "bell")).toHaveLength(10);
    expect(search(docs, "bell", { limit: 0 })).toHaveLength(1);
    expect(search(docs, "bell", { limit: -5 })).toHaveLength(1);
    expect(search(docs, "bell", { limit: 25 })).toHaveLength(25);
    expect(search(docs, "bell", { limit: 500 })).toHaveLength(50);
  });
  it("matches a word start only, with the term's own punctuation taken literally", () => {
    expect(search([d("entity", "x", "see a.b")], "a b")).toHaveLength(1);
    expect(search([d("entity", "x", "caféhouse")], "house")).toEqual([]);
    expect(search([d("entity", "Café", "x")], "cafe")).toHaveLength(1);
    expect(search([d("entity", "x", "7th gate")], "7")).toHaveLength(1);
  });
  it("reads a text of lines and tabs as one run of single spaces", () => {
    const [h] = search([d("entity", "x", "  one\n\ntwo\t three  ")], "two");
    expect(h?.hitSnippet).toBe("one two three");
  });
  it("snippets the title when there is no text", () => {
    const [h] = search([d("entity", "Old bell", "")], "bell");
    expect(h?.hitSnippet).toBe("Old bell");
  });
});

describe("id-like terms read the id itself", () => {
  const hash = "e1b2c3d4e5f6";
  const one = (text: string) => [d("history", "event", text, "ev")];
  it.each([
    ["q", `q${hash}`],
    ["th", `th${hash}`],
    ["cl", `cl${hash}`],
  ])("a %s id's start finds it, and its word does not", (p, id) => {
    expect(search(one(`See ${id}.`), id.slice(0, 7))).toHaveLength(1);
    expect(search(one(`See ${id}.`), p)).toEqual([]);
  });
  it("a stem's id tail with at least four digits finds it, a shorter one is read as a word", () => {
    const text = `See torch-e${hash}.`;
    expect(search(one(text), "ee1b2")).toHaveLength(1);
    expect(search(one(text), "ee1b")).toEqual([]);
    expect(search(one(text), `e${hash}`)).toHaveLength(1);
  });
  it("a q id's shortest start, four digits, finds it", () => {
    expect(search(one(`See q${hash}.`), "qe1b2")).toHaveLength(1);
    expect(search(one(`See q${hash}.`), "qe1b")).toEqual([]);
  });
});

describe("snippets", () => {
  const words = Array.from(
    { length: 80 },
    (_, i) => `w${String(i).padStart(3, "0")}`,
  );
  const long = words.join(" ");
  const snip = (text: string, q: string) =>
    search([d("entity", "t", text)], q)[0]?.hitSnippet;

  it("returns a text of 120 characters whole, and cuts one of 121", () => {
    const t120 = "ab ".repeat(39) + "abc";
    expect(t120).toHaveLength(120);
    expect(snip(t120, "abc")).toBe(t120);
    const t121 = `${t120}d`;
    expect(snip(t121, "ab")).not.toBe(t121);
    expect(snip(t121, "ab")?.endsWith("…")).toBe(true);
  });
  it("cuts at spaces with an ellipsis after, when the word is near the start", () => {
    const s = snip(long, "w000");
    expect(s?.startsWith("…")).toBe(false);
    expect(s?.endsWith("…")).toBe(true);
    expect(s?.startsWith("w000 w001")).toBe(true);
    // no longer than the window, and whole words only
    const body = (s ?? "").replace(/…$/, "");
    expect(body.length).toBeLessThanOrEqual(120);
    expect(body.length).toBeGreaterThan(100);
    for (const w of body.split(" ")) expect(words).toContain(w);
  });
  it("starts a third of the window before the word, cut at a space, with an ellipsis on both sides", () => {
    const s = snip(long, "w040") ?? "";
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith("…")).toBe(true);
    const body = s.slice(1, -1);
    expect(body).toContain("w040");
    for (const w of body.split(" ")) expect(words).toContain(w);
    // w040 is at 200; the window starts at 160, and the first whole word after a space is w033
    expect(body.startsWith("w033")).toBe(true);
    expect(body.length).toBeLessThanOrEqual(120);
    expect(body.length).toBeGreaterThan(100);
  });
  it("has no ellipsis after it when the text ends inside the window", () => {
    const s = snip(long, "w079") ?? "";
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith("…")).toBe(false);
    expect(s.endsWith("w079")).toBe(true);
  });
  it("cuts a text without spaces where the window ends", () => {
    const t = `${"a".repeat(150)}-needle${"b".repeat(150)}`;
    expect(snip(t, "needle")).toBe(`…${t.slice(111, 231)}…`);
  });
});
