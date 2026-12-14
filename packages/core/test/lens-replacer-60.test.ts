// Mutation tests (#60) for lens.ts's replacer: how a party lens rewrites each variant match of a
// hidden name or secret (docs/perception.md, "variants"). It is not exported: redact reaches it.
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import {
  type Claim,
  nameStamp,
  secretFact,
} from "../src/knowledge/knowledge.ts";
import { HIDDEN, makeLens } from "../src/views/lens.ts";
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
const npc = (
  id: string,
  name: string,
  shownAs?: string,
  secret = "",
  extra = "",
) =>
  `---\nbardo: npc\nid: ${id}\nname: "${name}"\n${shownAs === undefined ? "" : `shown_as: "${shownAs}"\n`}${secret}${extra}---\n`;
const lensOf = (texts: readonly string[], claims: readonly Claim[] = []) =>
  makeLens({ kind: "party" }, { config, entities: world(...texts), claims });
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

// Every spelling below differs from the name as written, so the matching before #68, which runs
// first, leaves it to the replacer.
const FIGURE = "a hooded figure";
const FULL_KAI = "\uff2b\uff41\uff49"; // full-width Kai
const KAI = npc("figure", "Kai", FIGURE);
const MARK = "\u0301"; // combining acute

describe("a hidden name's variants read as its shown-as (replacer, issue #68)", () => {
  const lens = lensOf([KAI]);
  it.each([
    ["full-width letters", FULL_KAI],
    ["an accent added", "Ka\u00ef"],
    ["an invisible character inside", "Ka\u200bi"],
    ["a Cyrillic look-alike letter", "K\u0430i"],
    ["another case", "KAI"],
  ])("%s", (_how, written) => {
    expect(lens.redact(`${written} nods`)).toBe(`${FIGURE} nods`);
  });
  it("replaces every match of a text, each as a whole word", () => {
    expect(lens.redact(`${FULL_KAI} ${FULL_KAI}-${FULL_KAI}.`)).toBe(
      `${FIGURE} ${FIGURE}-${FIGURE}.`,
    );
  });
  it("finds a name only as a whole word", () => {
    expect(lens.redact(`${FULL_KAI}x`)).toBe(`${FULL_KAI}x`);
    expect(lens.redact(`x${FULL_KAI}`)).toBe(`x${FULL_KAI}`);
  });
  it("reads a decomposed spelling as the composed name", () => {
    const zoe = lensOf([npc("z", "Zo\u00eb", "a tall man")]);
    expect(zoe.redact("ZOE\u0308 here")).toBe("a tall man here");
    expect(zoe.redact("Zoe\u0308x")).toBe("Zo\u00ebx");
  });
  it("does not join an invisible character beside a name to the next word", () => {
    const out = lens.redact(`${FULL_KAI}\u200bx nods`);
    expect(out).not.toMatch(/kai|\uff2b/i);
    expect(out).toContain(FIGURE);
  });
});

describe("a name written with a capital, met in lower case (replacer, issue #66)", () => {
  const will = lensOf([npc("w", "Will", "a grey stranger")]);
  it("reads as the shown-as where written as a name", () => {
    expect(will.redact("\uff37\uff49\uff4c\uff4c wait")).toBe(
      "a grey stranger wait",
    );
  });
  it("reads [hidden], never the shown-as, where it may be an ordinary word", () => {
    expect(will.redact("\uff57\uff49\uff4c\uff4c wait")).toBe(`${HIDDEN} wait`);
  });
  const vell = lensOf([npc("m", "Mara Vell", "a veiled woman")]);
  it("reads the whole name as the shown-as", () => {
    expect(
      vell.redact("\uff2d\uff41\uff52\uff41 \uff36\uff45\uff4c\uff4c"),
    ).toBe("a veiled woman");
  });
  it("reads a word of a name of more than one as [hidden] where it has a capital", () => {
    expect(vell.redact("\uff2d\uff41\uff52\uff41 waits")).toBe(
      `${HIDDEN} waits`,
    );
    expect(vell.redact("Mara\u200bVell")).toBe(`${HIDDEN}\u200b${HIDDEN}`);
  });
  it("shows a word of a name of more than one in lower case, full-width too since the fold reads it as the same word (SECURITY.md: `a vell of mist`)", () => {
    expect(vell.redact("\uff56\uff45\uff4c\uff4c of mist")).toBe(
      "\uff56\uff45\uff4c\uff4c of mist",
    );
  });
});

describe("names that read as more than one hidden entity (replacer)", () => {
  it("reads [hidden], never either shown-as, for one name two entities share", () => {
    const rex = lensOf([
      npc("a", "Rex", "a tall man"),
      npc("b", "Rex", "a short man"),
    ]);
    expect(rex.redact("\uff32\uff45\uff58 waits")).toBe(`${HIDDEN} waits`);
  });
  it("reads [hidden] for a word through a Greek N beside a hidden Nina and Vina", () => {
    const lens = lensOf([
      npc("a", "Nina", "a stranger"),
      npc("b", "Vina", "a stranger"),
    ]);
    expect(lens.redact("\u039dina x")).toBe(`${HIDDEN} x`);
  });
  it("reads the shown-as for a Greek N where only one hidden name fits", () => {
    const lens = lensOf([npc("a", "Nina", "a stranger")]);
    expect(lens.redact("\u039dina x")).toBe("a stranger x");
  });
  it("hides a variant of a hidden name beside a known name that holds it (SECURITY.md: over-hiding)", () => {
    const lens = lensOf([
      '---\nbardo: place\nid: lantern-inn\nname: "The Lantern Inn"\n---\n',
      npc("barmaid", "Inn", "a barmaid"),
    ]);
    expect(lens.redact("The Lantern Inn")).toBe("The Lantern Inn");
    expect(lens.redact("The Lantern \uff29\uff4e\uff4e")).toBe(
      `The Lantern ${HIDDEN}`,
    );
  });
});

describe("a secret value (replacer)", () => {
  const SCHOLAR = npc(
    "scholar",
    "Scholar",
    undefined,
    'secret:\n  word: "black-sigil"\n',
  );
  const FULL = "\uff42\uff4c\uff41\uff43\uff4b-\uff53\uff49\uff47\uff49\uff4c";
  it("is hidden in a variant, whatever stands around it", () => {
    const lens = lensOf([SCHOLAR]);
    expect(lens.redact(`the ${FULL}`)).toBe(`the ${HIDDEN}`);
    expect(lens.redact(`x-${FULL}-x.`)).toBe(`x-${HIDDEN}-x.`);
    expect(lens.redact("the Black\u200b-Sigil")).toBe(`the ${HIDDEN}`);
  });
  it("shows where the viewer learned it", () => {
    const lens = lensOf([SCHOLAR], [told("scholar", "word", "black-sigil")]);
    expect(lens.redact(`the ${FULL}`)).toBe(`the ${FULL}`);
  });
  it("stays hidden where the viewer learned another value", () => {
    const lens = lensOf([SCHOLAR], [told("scholar", "word", "red-sigil")]);
    expect(lens.redact(`the ${FULL}`)).toBe(`the ${HIDDEN}`);
  });
  it("hides a secret that reads as a word of Bardo's own only as written otherwise", () => {
    const lens = lensOf([
      npc("c", "Clerk", undefined, 'secret:\n  word: "C\u00f3de"\n'),
    ]);
    expect(lens.redact("the code")).toBe("the code");
    expect(lens.redact("the C\u00f3de")).toBe(`the ${HIDDEN}`);
    expect(lens.redact("the CODE\u200b")).toBe("the CODE\u200b");
  });
});

describe("the marks beside a match (replacer, docs/perception.md)", () => {
  const lens = lensOf([KAI]);
  it("go with it where the text's end follows them", () => {
    expect(lens.redact(`${FULL_KAI}${MARK}`)).toBe(FIGURE);
    expect(lens.redact(`${FULL_KAI}${MARK}${MARK}`)).toBe(FIGURE);
  });
  it("go with it where a space follows them", () => {
    expect(lens.redact(`${FULL_KAI}${MARK} nods`)).toBe(`${FIGURE} nods`);
  });
  it("go with it where the text's start or a space stands before them", () => {
    expect(lens.redact(`${MARK}${FULL_KAI}`)).toBe(FIGURE);
    expect(lens.redact(`so ${MARK}${FULL_KAI}`)).toBe(`so ${FIGURE}`);
  });
  it("stay where a letter or a sign follows them, as a stray mark beside a shown-as", () => {
    expect(lens.redact(`${FULL_KAI}${MARK}x`)).toBe(`${FIGURE}${MARK}x`);
    expect(lens.redact(`${FULL_KAI}${MARK}-x`)).toBe(`${FIGURE}${MARK}-x`);
    expect(lens.redact(`${FULL_KAI}${MARK}.`)).toBe(`${FIGURE}${MARK}.`);
  });
  it("stay where a letter stands before them", () => {
    expect(lens.redact(`x${MARK}${FULL_KAI}`)).toBe(`x${MARK}${FIGURE}`);
  });
  it("of another script stay, and the names beside them are hidden (Elena\u0e31fire-opal)", () => {
    const lens2 = lensOf([
      npc("e", "Elena", "a nurse", 'secret:\n  word: "fire-opal"\n'),
    ]);
    expect(lens2.redact("\uff25\uff4c\uff45\uff4e\uff41\u0e31fire-opal")).toBe(
      `a nurse\u0e31${HIDDEN}`,
    );
  });
  it("a name begins with are found without them, and go with it", () => {
    const una = lensOf([npc("u", `${MARK}\u00dana`, "a tall man")]);
    expect(una.redact(`x ${MARK}Una`)).toBe("x a tall man");
  });
});

describe("a text read for Bardo's own words and scripts (replacer, RedactOptions)", () => {
  it("leaves a hidden name that is one of Bardo's words alone in text Bardo rendered (fixedWords)", () => {
    const lens = lensOf([npc("e", "End", "a stranger")]);
    expect(lens.redact("End of day", { fixedWords: true })).toBe("End of day");
    expect(lens.redact("End of day")).toBe("a stranger of day");
  });
  it("finds a name a Korean particle follows only in a recap's text (SECURITY.md: scripts without spaces)", () => {
    const lens = lensOf([npc("k", "\uae40\ubbfc\uc900", "a tall man")]);
    expect(lens.redact("\uae40\ubbfc\uc900\uc744 \ubd24\ub2e4")).toBe(
      "\uae40\ubbfc\uc900\uc744 \ubd24\ub2e4",
    );
    expect(
      lens.redact("\uae40\ubbfc\uc900\uc744 \ubd24\ub2e4", { unspaced: true }),
    ).toBe("a tall man\uc744 \ubd24\ub2e4");
  });
});

describe("the marks a name or value begins or ends with (replacer, docs/perception.md)", () => {
  const DEV = "\u0915\u092e\u0932\u093e"; // a name in Devanagari
  const CGJ = "\u034f"; // a combining mark a name may end with
  const girl = lensOf([npc("d", `${DEV}${CGJ}`, "a girl")]);
  it("go with a match where a sign or the text's end follows", () => {
    expect(girl.redact(`${DEV}${CGJ}.`)).toBe("a girl.");
    expect(girl.redact(`(${DEV}${CGJ})`)).toBe("(a girl)");
    expect(girl.redact(`x ${DEV}${CGJ}-x`)).toBe("x a girl-x");
  });
  it("stay where a letter follows them", () => {
    expect(girl.redact(`${DEV}${CGJ}x`)).toBe(`a girl${CGJ}x`);
  });
  const una = lensOf([npc("u", `${MARK}\uff35na`, "a girl")]);
  it("a name begins with go with a match where the text's start, a sign or a space stands before them", () => {
    expect(una.redact(`x-${MARK}\uff35na.`)).toBe("x-a girl.");
    expect(una.redact(`(${MARK}\uff35na)`)).toBe("(a girl)");
    expect(una.redact(`${MARK}\uff35na`)).toBe("a girl");
  });
  it("a name begins with stay where a letter stands before them", () => {
    expect(una.redact(`x${MARK}\uff35na`)).toBe(`x${MARK}a girl`);
  });
  it("a secret value ends with go with it where a sign or the text's end follows", () => {
    const lens = lensOf([
      npc("s", "Scholar", undefined, `secret:\n  w: "${DEV}${CGJ}"\n`),
    ]);
    expect(lens.redact(`${DEV}${CGJ}.`)).toBe(`${HIDDEN}.`);
    expect(lens.redact(`(${DEV}${CGJ})`)).toBe(`(${HIDDEN})`);
  });
});

describe("a name that is a number (replacer, RedactOptions.bookkeeping)", () => {
  const four = lensOf([npc("n", "4", "a number")]);
  const FULL_4 = "\uff14";
  it("is hidden in prose", () => {
    expect(four.redact(`x ${FULL_4} y`)).toBe("x a number y");
    expect(four.redact(`x ${FULL_4} y`, { bookkeeping: true })).toBe(
      "x a number y",
    );
  });
  it("is hidden in an id, a date or a time, except in Bardo's own bookkeeping (lens.ts RedactOptions.bookkeeping: a number in Bardo's ids and times is not hidden there)", () => {
    for (const id of [
      `r-${FULL_4}`,
      `${FULL_4}:12`,
      `12:${FULL_4}`,
      `${FULL_4}-a`,
    ]) {
      expect(four.redact(id)).toContain("a number");
      expect(four.redact(id, { bookkeeping: true })).toBe(id);
    }
  });
});

describe("a name that folds onto a lower-case word (replacer, SECURITY.md: a hidden name masks words)", () => {
  it("reads [hidden] where any word of a whole name is in lower case", () => {
    const lens = lensOf([npc("m", "Mara Vell", "a veiled woman")]);
    expect(
      lens.redact("\uff2d\uff41\uff52\uff41 \uff56\uff45\uff4c\uff4c"),
    ).toBe(HIDDEN);
    expect(
      lens.redact("\uff4d\uff41\uff52\uff41 \uff36\uff45\uff4c\uff4c"),
    ).toBe(HIDDEN);
  });
  it("reads the shown-as for one entity's two names, through a Greek N", () => {
    const lens = lensOf([
      npc("m", "Nina", "a girl", "", 'aliases: ["Vina"]\n'),
    ]);
    expect(lens.redact("\u039dina x")).toBe("a girl x");
  });
});

describe("a known name beside a hidden one that folds onto it (replacer, docs/perception.md)", () => {
  const ide = lensOf([npc("k", "Id\u00e9"), npc("h", "Ide", "a pilgrim")]);
  it("a known Id\u00e9 reads as it is and the hidden Ide as its shown-as", () => {
    expect(ide.redact("x Id\u00e9. Ide!")).toBe("x Id\u00e9. a pilgrim!");
    expect(ide.redact("Id\u00e9-Ide")).toBe("Id\u00e9-a pilgrim");
  });
  it("a spelling that is not the known name as written reads [hidden]", () => {
    expect(ide.redact("\uff29\uff44\u00e9")).toBe(HIDDEN);
    expect(ide.redact("Id\u00e9\u0301")).toBe(HIDDEN);
  });
  it("a known name is found only as a whole word", () => {
    expect(ide.redact("Id\u00e9x")).toBe("Id\u00e9x");
  });
  const rose = lensOf([
    npc("k", "Ros\u00e9 Marin"),
    npc("h", "Rose", "a girl"),
  ]);
  it("a word of a known name reads as it is, the hidden Rose beside it as its shown-as", () => {
    expect(rose.redact("Ros\u00e9 Marin")).toBe("Ros\u00e9 Marin");
    expect(rose.redact("Ros\u00e9 and Rose")).toBe("Ros\u00e9 and a girl");
    expect(rose.redact("Rose Marin")).toBe("a girl Marin");
  });
  it("a variant of the known name that is not written as it reads [hidden]", () => {
    expect(rose.redact("\uff32os\u00e9 Marin")).toBe(`${HIDDEN} Marin`);
  });
});
