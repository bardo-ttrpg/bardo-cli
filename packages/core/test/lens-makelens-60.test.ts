// Mutation tests (#60) for lens.ts's makeLens: the lens of a view (docs/perception.md, "Names" and
// "The GM's free text"). The GM's lens is the truth; a party lens shows a hidden entity as its
// shown-as and a secret as [hidden].
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import {
  type Claim,
  nameStamp,
  secretFact,
} from "../src/knowledge/knowledge.ts";
import { makeLens, type Protected } from "../src/views/lens.ts";
import type { Entity } from "../src/world.ts";

const entity = (text: string): Entity => {
  const { header, body } = parseEntityFile(text);
  if (!header) throw new Error("no header");
  return { path: `npcs/${header.id}.md`, header, body };
};
const world = (...texts: string[]) =>
  new Map(
    texts.map((t) => {
      const e = entity(t);
      return [e.header.id, e] as const;
    }),
  );
const config = { ...defaultConfig("T"), party: ["wren"] };
const WREN = '---\nbardo: character\nid: wren\nname: "Wren"\n---\n';
const npc = (
  id: string,
  name: string,
  shownAs?: string,
  extra = "",
  kind = "npc",
) =>
  `---\nbardo: ${kind}\nid: ${id}\nname: "${name}"\n${shownAs === undefined ? "" : `shown_as: "${shownAs}"\n`}${extra}---\n`;
const party = (
  texts: readonly string[],
  claims: readonly Claim[] = [],
  retired: readonly Protected[] = [],
) =>
  makeLens(
    { kind: "party" },
    { config, entities: world(...texts), claims, retired },
  );
const gmLens = (texts: readonly string[], retired: readonly Protected[] = []) =>
  makeLens(
    { kind: "gm" },
    { config, entities: world(...texts), claims: [], retired },
  );
const told = (entityId: string, key: string, value: string): Claim => ({
  id: `k_${entityId}_${key}`,
  holder: "wren",
  about: { kind: "fact", id: secretFact(entityId, key) },
  mode: "told",
  aware: true,
  state: "active",
  source: { kind: "event", ref: "ev-1" },
  sourceRevision: 1,
  at: 1,
  secret: true,
  valued: nameStamp(value),
});
const KAI = npc("figure", "Kai", "a hooded figure");

describe("the GM's lens shows the truth", () => {
  const gm = gmLens([WREN, KAI]);
  it("names the view, its viewers and the party", () => {
    expect(gm.kind).toBe("gm");
    expect(gm.view).toBe("gm");
    expect(gm.viewers).toEqual([]);
    expect(gm.party).toEqual(["wren"]);
  });
  it("knows every entity", () => {
    expect(gm.knows("figure")).toBe(true);
    expect(gm.knows("nobody")).toBe(true);
  });
  it("changes no text, value or token", () => {
    expect(gm.redact("Kai spoke")).toBe("Kai spoke");
    expect(gm.mainRedact("Kai spoke")).toBe("Kai spoke");
    expect(gm.redactValue("Kai")).toBe("Kai");
    expect(gm.redactValue(7)).toBe(7);
    expect(gm.tokenize("Kai spoke")).toBe("Kai spoke");
  });
  it("hides no key and leaves no fixed word", () => {
    expect(gm.hides("figure", "code")).toBe(false);
    expect(gm.fixedWordHits("Kai")).toEqual([]);
  });
  it("displays an entity by its current name, else the header's, else its id", () => {
    expect(gm.display("figure")).toEqual({ id: "figure", name: "Kai" });
    // one that hid behind a shown-as keeps hiding behind it
    expect(gm.display("gone", { name: "Old", shownAs: "x" })).toEqual({
      id: "gone",
      name: "x",
    });
    expect(gm.display("gone", { name: "Old" })).toEqual({
      id: "gone",
      name: "Old",
    });
    expect(gm.display("gone")).toEqual({ id: "gone", name: "gone" });
  });
  it("reads a name's stamp as the current name or a retired one, else the id", () => {
    const retired: Protected[] = [
      { id: "figure", names: ["Old Kai"], shownAs: "a figure", secrets: [] },
      { id: "other", names: ["Zed"], secrets: [] },
    ];
    const lens = gmLens([WREN, KAI], retired);
    expect(lens.textName("figure", nameStamp("Kai"))).toBe("Kai");
    expect(lens.textName("figure", nameStamp("Old Kai"))).toBe("Old Kai");
    expect(lens.textName("figure", nameStamp("Zed"))).toBe("figure");
    expect(lens.textName("figure", nameStamp("Nobody"))).toBe("figure");
    expect(lens.textName("other", nameStamp("Zed"))).toBe("Zed");
    expect(lens.textName("gone", nameStamp("Zed"))).toBe("gone");
  });
});

const sec = (v: string, key = "word") => `secret:\n  ${key}: "${v}"\n`;

describe("a party lens hides what the GM hides", () => {
  it("hides a fact or counter whose key the entity keeps secret, in any case", () => {
    const lens = party([
      WREN,
      npc("ide", "Ide", "a pilgrim", sec("black-sigil", "code")),
    ]);
    expect(lens.hides("ide", "code")).toBe(true);
    expect(lens.hides("ide", "CODE")).toBe(true);
    expect(lens.hides("ide", "mood")).toBe(false);
    expect(lens.hides("wren", "code")).toBe(false);
    expect(lens.hides("nobody", "code")).toBe(false);
  });
  it("redacts a text value and leaves a number or boolean alone", () => {
    const lens = party([WREN, KAI]);
    expect(lens.redactValue("Kai")).toBe("a hooded figure");
    expect(lens.redactValue(7)).toBe(7);
    expect(lens.redactValue(false)).toBe(false);
  });
  it("names the party's view and its viewers", () => {
    const lens = party([WREN, KAI]);
    expect(lens.kind).toBe("party");
    expect(lens.viewers).toEqual(["wren"]);
    expect(lens.party).toEqual(["wren"]);
  });
  it("reads a hidden name that is one of Bardo's words, and says where it stands", () => {
    const lens = party([WREN, npc("c", "Code", "a pilgrim")]);
    expect(lens.fixedWordHits("a Code b CODE")).toEqual([
      [2, 6],
      [9, 13],
    ]);
    expect(party([WREN, KAI]).fixedWordHits("Kai")).toEqual([]);
  });
  it("hides two fixed-word names, each on its own", () => {
    const lens = party([
      WREN,
      npc("c", "Code", "a pilgrim"),
      npc("h", "Hint", "a monk"),
    ]);
    expect(lens.fixedWordHits("code hint")).toEqual([
      [0, 4],
      [5, 9],
    ]);
  });
  it("hides a secret that is a word of Bardo's, written otherwise, only as written", () => {
    const lens = party([WREN, npc("x", "Ide", "a pilgrim", sec("T\u00f4"))]);
    expect(lens.redact("T\u00f4 and T\u00d4")).toBe("[hidden] and [hidden]");
    expect(lens.redact("to and TO")).toBe("to and TO");
  });
  it("hides a name that is one of Bardo's words, written otherwise, only as written", () => {
    const lens = party([WREN, npc("x", "T\u00f4", "a pilgrim")]);
    expect(lens.redact("T\u00f4 and to")).toBe("a pilgrim and to");
  });
});

describe("a name two hidden entities share, or a word of one", () => {
  it("reads a word shared by two hidden names as [hidden], never either shown-as", () => {
    const lens = party([
      WREN,
      npc("x", "Mara", "a pilgrim"),
      npc("y", "Mara Vell", "a smith"),
    ]);
    expect(lens.redact("Mara Vell")).toBe("a smith");
    expect(lens.redact("Mara")).toBe("[hidden]");
    expect(lens.redact("Vell")).toBe("[hidden]");
  });
  it("hides each capitalised word of a hidden name of two words on its own", () => {
    const lens = party([WREN, npc("x", "Mara Vell", "a pilgrim")]);
    expect(lens.redact("Mara Vell, Mara and Vell")).toBe(
      "a pilgrim, [hidden] and [hidden]",
    );
  });
  it("reads two hidden names that share a shown-as as that shown-as", () => {
    const lens = party([
      WREN,
      npc("x", "Kai", "a hooded figure"),
      npc("y", "Oda", "a hooded figure"),
    ]);
    expect(lens.redact("Kai and Oda")).toBe(
      "a hooded figure and a hooded figure",
    );
  });
  it("never shows the shown-as for a word of a name the view knows another entity by (issue #66)", () => {
    const lens = party([WREN, KAI, npc("sir", "Sir Kai")]);
    expect(lens.redact("Sir Kai and Kai")).toBe("Sir Kai and [hidden]");
  });
  it("keeps a known name that only folds onto a hidden one (a known Id\u00e9 beside a hidden Ide)", () => {
    const lens = party([
      WREN,
      npc("x", "Ide", "a pilgrim"),
      npc("kn", "Id\u00e9"),
    ]);
    expect(lens.redact("Id\u00e9 and Ide")).toBe("Id\u00e9 and a pilgrim");
    expect(lens.redact("Id\u00e9x")).toBe("Id\u00e9x");
  });
  it("keeps a known word of a longer name that a hidden name folds onto", () => {
    const lens = party([
      WREN,
      npc("x", "Rose", "a sprite"),
      npc("kn", "Ros\u00e9 Marin"),
    ]);
    expect(lens.redact("Ros\u00e9 Marin, Ros\u00e9")).toBe(
      "Ros\u00e9 Marin, Ros\u00e9",
    );
    expect(lens.redact("Rose")).toBe("a sprite");
    expect(lens.redact("rose")).toBe("[hidden]");
  });
  it("keeps an entity's own id when a known entity's id holds a hidden name", () => {
    const lens = party([WREN, KAI, npc("kai-of-the-moor", "Moor")]);
    expect(lens.redact("kai-of-the-moor")).toBe("kai-of-the-moor");
  });
});

describe("a shown-as that points at another hidden name", () => {
  const loop = (kind: string, extra: string[] = []) =>
    party([
      WREN,
      npc("a1", "Vell", "the Orsk ruins", "", kind),
      npc("b1", "Orsk", "the Vell ruins", "", kind),
      ...extra,
    ]);
  it("reads someone for people whose shown-as names each other", () => {
    expect(loop("npc").redact("Vell and Orsk")).toBe("someone and someone");
  });
  it("reads somewhere for places", () => {
    expect(loop("place").redact("Vell and Orsk")).toBe(
      "somewhere and somewhere",
    );
  });
  it("reads [hidden] where the fallback word is itself a hidden name", () => {
    expect(
      loop("place", [npc("s", "Somewhere", "a spot")]).redact("Vell and Orsk"),
    ).toBe("[hidden] and [hidden]");
    expect(
      loop("npc", [npc("s", "Someone", "a body")]).redact("Vell and Orsk"),
    ).toBe("[hidden] and [hidden]");
  });
  it("shows the fallback inside the shown-as a view displays", () => {
    expect(loop("npc").display("a1")).toEqual({ name: "the someone ruins" });
  });
});

const learnedName = (entityId: string, value: string): Claim => ({
  id: `k_${entityId}_name`,
  holder: "wren",
  about: { kind: "name", id: entityId },
  mode: "told",
  aware: true,
  state: "active",
  source: { kind: "event", ref: "ev-1" },
  sourceRevision: 1,
  at: 1,
  secret: false,
  named: nameStamp(value),
});
const plain = (id: string, name: string): Protected => ({
  id,
  names: [name],
  secrets: [],
});
const gone = (id: string, name: string, extra: Partial<Protected> = {}) =>
  ({
    id,
    names: [name],
    shownAs: "a woman",
    secrets: [],
    ...extra,
  }) as Protected;

describe("what a view knows of an entity (knows)", () => {
  it("knows an id no one hid", () => {
    expect(party([WREN, KAI]).knows("nobody")).toBe(true);
  });
  it("does not know an entity shown-as until its name is learned", () => {
    expect(party([WREN, KAI]).knows("figure")).toBe(false);
    expect(
      party([WREN, KAI], [learnedName("figure", "Kai")]).knows("figure"),
    ).toBe(true);
  });
  it("knows its own character, whatever the character's shown-as", () => {
    const own = npc("wren", "Wren", "a traveller", "", "character");
    const lens = party([own]);
    expect(lens.knows("wren")).toBe(true);
    expect(lens.display("wren")).toEqual({ id: "wren", name: "Wren" });
  });
  it("does not know a name its own character has since given up", () => {
    expect(party([], [], [gone("wren", "Old")]).knows("wren")).toBe(false);
    expect(party([WREN], [], [gone("other", "Old")]).knows("other")).toBe(
      false,
    );
  });
  it("reads a gone entity by its latest hidden name, over a later plain one", () => {
    const lens = party([WREN], [], [gone("g", "Orla"), plain("g", "Orla")]);
    expect(lens.knows("g")).toBe(false);
    expect(lens.display("g")).toEqual({ name: "a woman" });
  });
  it("knows a gone entity that hid nothing, and shows the name the log kept", () => {
    const lens = party([WREN], [], [plain("g", "Orla")]);
    expect(lens.knows("g")).toBe(true);
    expect(lens.display("g")).toEqual({ id: "g", name: "Orla" });
    expect(lens.display("g", { name: "Zed" })).toEqual({
      id: "g",
      name: "Zed",
    });
  });
  it("lifts a split part's protection when the entity it never stood apart from is known", () => {
    const own = '---\nbardo: character\nid: wren\nname: "Orla"\n---\n';
    const lens = party(
      [own],
      [],
      [gone("part", "Orla", { of: "wren" }), gone("alone", "Orla")],
    );
    expect(lens.knows("part")).toBe(true);
    expect(lens.knows("alone")).toBe(false);
  });
  it("shows a gone entity's header name once the view learned it, else its shown-as", () => {
    const lens = party([WREN], [learnedName("g", "Orla")], []);
    expect(lens.display("g", { name: "Orla", shownAs: "a woman" })).toEqual({
      id: "g",
      name: "Orla",
    });
    expect(
      party([WREN]).display("g", { name: "Orla", shownAs: "a woman" }),
    ).toEqual({
      name: "a woman",
    });
    expect(party([WREN]).display("g", { name: "Orla" })).toEqual({
      id: "g",
      name: "Orla",
    });
    expect(party([WREN]).display("g")).toEqual({ id: "g", name: "g" });
  });
  it("shows a hidden entity as its shown-as, or [hidden] with none", () => {
    expect(party([WREN, KAI]).display("figure")).toEqual({
      name: "a hooded figure",
    });
    expect(party([WREN], [], [plain("g", "Orla")]).display("g").name).toBe(
      "Orla",
    );
  });
});

describe("how a name written into a sight reads now (textName)", () => {
  const retired = [gone("old", "Orla")];
  const lens = party([WREN, KAI, npc("pub", "Open")], [], retired);
  it("reads a hidden name as its shown-as, or [hidden] where it was an ordinary word", () => {
    expect(lens.textName("figure", nameStamp("Kai"))).toBe("a hooded figure");
    expect(lens.textName("figure", nameStamp("Kai"), true)).toBe("[hidden]");
    expect(lens.textName("old", nameStamp("Orla"))).toBe("a woman");
    expect(lens.textName("old", nameStamp("Orla"), true)).toBe("[hidden]");
  });
  it("reads [hidden] where nothing tells what the name was", () => {
    expect(lens.textName("figure", nameStamp("Zed"))).toBe("[hidden]");
    expect(lens.textName("nobody", nameStamp("Kai"))).toBe("[hidden]");
    expect(lens.textName("pub", nameStamp("Open"))).toBe("[hidden]");
  });
  it("reads a name that is another entity's with that entity's stamp only", () => {
    const two = party([WREN, KAI, npc("oda", "Oda", "a monk")]);
    expect(two.textName("oda", nameStamp("Kai"))).toBe("[hidden]");
    expect(two.textName("oda", nameStamp("Oda"))).toBe("a monk");
  });
  it("reads the name itself once the view learns it", () => {
    const learnt = party([WREN, KAI], [learnedName("figure", "Kai")]);
    expect(learnt.textName("figure", nameStamp("Kai"))).toBe("Kai");
  });
});

describe("a hidden name inside an id", () => {
  it("reads as the shown-as of the entity it hides", () => {
    const lens = party([
      WREN,
      npc("kai-of-moor", "Moor", "a hermit"),
      npc("x", "Kai", "a pilgrim"),
    ]);
    expect(lens.redact("kai-of-moor")).toBe("a hermit");
    expect(lens.redact("Kai")).toBe("a pilgrim");
  });
});

describe("a secret learned by a split part's whole", () => {
  const ide = npc("x", "Ide", "a pilgrim", sec("black-sigil"));
  const parts = [
    gone("part", "Zed", { secrets: ["black-sigil"], of: "x" }),
    gone("p2", "Zed2", { secrets: ["orange-key"], of: "x" }),
    gone("p3", "Zed3", { secrets: ["blue-key"] }),
  ];
  const lens = party([WREN, ide], [told("x", "word", "black-sigil")], parts);
  it("is open for the part, as it is for the whole", () => {
    expect(lens.redact("black-sigil")).toBe("black-sigil");
  });
  it("stays hidden where the whole did not learn it, and where there is no whole", () => {
    expect(lens.redact("orange-key and blue-key")).toBe(
      "[hidden] and [hidden]",
    );
  });
  it("is hidden for a part whose secret nobody learned", () => {
    expect(party([WREN, ide], [], parts).redact("black-sigil")).toBe(
      "[hidden]",
    );
  });
  it("is hidden for a part whose whole did not learn this value", () => {
    const lensOnly = party(
      [WREN, ide],
      [told("x", "word", "black-sigil")],
      [gone("part", "Zed", { secrets: ["black-sigil"] })],
    );
    expect(lensOnly.redact("black-sigil")).toBe("[hidden]");
  });
});

// The views run the matching before #68 first, which reads a name as written; each text below is
// written in full-width letters, so that only the variant matching of the lens reads it.
describe("variant spellings of hidden names read as the lens decides (full-width letters)", () => {
  const wide = (s: string) =>
    s.replace(/[A-Za-z]/g, (c) =>
      String.fromCodePoint((c.codePointAt(0) as number) + 0xfee0),
    );
  const loop = (kind: string, extra: string[] = []) =>
    party([
      WREN,
      npc("a1", "Vell", "the Orsk ruins", "", kind),
      npc("b1", "Orsk", "the Vell ruins", "", kind),
      ...extra,
    ]);
  const both = `${wide("Vell")} and ${wide("Orsk")}`;
  it("reads someone where two people's shown-as name each other", () => {
    expect(loop("npc").redact(both)).toBe("someone and someone");
  });
  it("reads somewhere where two places' shown-as name each other", () => {
    expect(loop("place").redact(both)).toBe("somewhere and somewhere");
  });
  it("reads [hidden] where that fallback word is itself a hidden name", () => {
    expect(loop("place", [npc("s", "Somewhere", "a spot")]).redact(both)).toBe(
      "[hidden] and [hidden]",
    );
    expect(loop("npc", [npc("s", "Someone", "a body")]).redact(both)).toBe(
      "[hidden] and [hidden]",
    );
  });
  it("reads a word two hidden names share as [hidden], the longer name as its shown-as", () => {
    const lens = party([
      WREN,
      npc("x", "Mara", "a pilgrim"),
      npc("y", "Mara Vell", "a smith"),
    ]);
    expect(
      lens.redact(`${wide("Mara")}, ${wide("Mara Vell")}, ${wide("Vell")}`),
    ).toBe("[hidden], a smith, [hidden]");
  });
  it("hides each word of a two-word name on its own, and the name as its shown-as", () => {
    const lens = party([WREN, npc("x", "Mara Vell", "a pilgrim")]);
    expect(
      lens.redact(`${wide("Mara Vell")}, ${wide("Mara")} and ${wide("Vell")}`),
    ).toBe("a pilgrim, [hidden] and [hidden]");
  });
  it("reads a word of a known entity's name as [hidden], never the shown-as", () => {
    const lens = party([WREN, KAI, npc("sir", "Sir Kai")]);
    expect(lens.redact(wide("Kai"))).toBe("[hidden]");
  });
  it("reads a variant of a hidden name inside an id as the shown-as", () => {
    const lens = party([
      WREN,
      npc("kai-of-moor", "Moor", "a hermit"),
      npc("x", "Kai", "a pilgrim"),
    ]);
    expect(lens.redact(wide("kai-of-moor"))).toBe("a hermit");
  });
  it("reads a capital as the shown-as and lower case as [hidden]", () => {
    const lens = party([WREN, npc("x", "Kai", "a pilgrim")]);
    expect(lens.redact(`${wide("kai")} ${wide("Kai")} ${wide("KAI")}`)).toBe(
      "[hidden] a pilgrim a pilgrim",
    );
  });
  it("reads two fixed-word names as their shown-as", () => {
    const lens = party([
      WREN,
      npc("c", "Code", "a pilgrim"),
      npc("h", "Hint", "a monk"),
    ]);
    expect(lens.redact(`${wide("Code")} ${wide("Hint")}`)).toBe(
      "a pilgrim a monk",
    );
  });
  it("hides a secret value in every case", () => {
    const lens = party([WREN, npc("x", "Ide", "a pilgrim", sec("Rose"))]);
    expect(lens.redact(`${wide("rose")} ${wide("ROSE")}`)).toBe(
      "[hidden] [hidden]",
    );
  });
  it("hides a secret value written with another mark or full-width", () => {
    const lens = party([WREN, npc("x", "Ide", "a pilgrim", sec("T\u00e9st"))]);
    expect(lens.redact(`${wide("T\u00e9st")}, Test, T\u0301est`)).toBe(
      "[hidden], [hidden], [hidden]",
    );
  });
  it("hides the id of an entity the view does not know where it holds a hidden name", () => {
    const lens = party([
      WREN,
      npc("x", "Kai", "a pilgrim"),
      npc("kai-guard", "Orla", "a woman"),
    ]);
    expect(lens.redact(wide("kai-guard"))).toBe("[hidden]");
  });
  it("hides the id of a gone entity the view does not know, held name and all", () => {
    const lens = party(
      [WREN, npc("x", "Kai", "a pilgrim")],
      [],
      [gone("kai-guard", "Orla")],
    );
    expect(lens.redact(wide("kai-guard"))).toBe("[hidden]");
  });
  it("hides a name that is also a secret value as the secret", () => {
    const lens = party([WREN, npc("x", "Kai", "a pilgrim", sec("Kai"))]);
    expect(lens.redact(wide("Kai"))).toBe("[hidden]");
  });
});
