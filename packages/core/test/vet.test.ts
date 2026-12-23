// bardo vet (#168): a draft narration checked against what the party may hear, with the lens's
// own knowledge: whole words through the views' fold, only where the lens still hides them.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { type Claim, nameStamp } from "../src/knowledge/knowledge.ts";
import { makeLens } from "../src/views/lens.ts";
import { GM_TEXT_MIN, GM_TEXT_RUN, vetNarration } from "../src/views/vet.ts";
import type { Entity } from "../src/world.ts";

const entity = (text: string): Entity => {
  const { header, body } = parseEntityFile(text);
  if (!header) throw new Error("no header");
  return { path: `${header.kind}s/${header.id}.md`, header, body };
};
const PILGRIM = `---
bardo: npc
id: hooded-pilgrim
name: "Sister Ide"
aliases: ["Old Marrow"]
shown_as: "a hooded pilgrim"
at: inn
secret:
  carries: "the cellar key"
  pin: 4417
---

A pilgrim by the fire.

## GM only

She took the bell's clapper so the bell could not ring the alarm. Short one. Nobody knows the way.
`;
const ODA = '---\nbardo: character\nid: oda\nname: "Oda"\nat: inn\n---\n';
const INN = '---\nbardo: place\nid: inn\nname: "The Inn"\n---\n';
const told = (about: string, asserts: string): Claim => ({
  id: "k_oda",
  holder: "oda",
  about: { kind: "name", id: about },
  mode: "told",
  aware: true,
  state: "active",
  source: { kind: "event", ref: "ev-1" },
  sourceRevision: 1,
  at: 1,
  secret: false,
  named: nameStamp(asserts),
});
const vet = (draft: string, claims: readonly Claim[] = []) => {
  const entities = new Map(
    [ODA, INN, PILGRIM].map((t) => {
      const e = entity(t);
      return [e.header.id, e] as const;
    }),
  );
  const lens = makeLens(
    { kind: "party" },
    { config: { ...defaultConfig("T"), party: ["oda"] }, entities, claims },
  );
  return vetNarration(draft, lens, entities);
};
const codes = (draft: string, claims: readonly Claim[] = []) =>
  vet(draft, claims).map((f) => `${f.code}:${f.found}`);

describe("vetNarration", () => {
  it("names a hidden name with the shown-as to say instead", () => {
    expect(vet("Sister Ide nods.")).toEqual([
      {
        code: "HIDDEN_NAME",
        found: "Sister Ide",
        use: "a hooded pilgrim",
        id: "hooded-pilgrim",
      },
    ]);
  });
  it("names an alias, and a word of a name by itself", () => {
    expect(codes("Old Marrow smiles.")).toEqual(["HIDDEN_NAME:Old Marrow"]);
    expect(codes("Then Ide spoke.")).toEqual(["HIDDEN_NAME:Ide"]);
  });
  it("reads a spelling the views fold (accents, case)", () => {
    expect(codes("Then Ïde spoke.")).toEqual(["HIDDEN_NAME:Ide"]);
    expect(codes("SISTER IDE spoke.")).toEqual(["HIDDEN_NAME:Sister Ide"]);
  });
  it("matches whole words only", () => {
    expect(codes("The ideal pilgrim hides.")).toEqual([]);
  });
  it("passes the shown-as and plain description", () => {
    expect(codes("A hooded pilgrim sits by the fire.")).toEqual([]);
  });
  it("passes a name the party has learned", () => {
    expect(
      codes("Sister Ide nods.", [told("hooded-pilgrim", "Sister Ide")]),
    ).toEqual([]);
  });
  it("names a secret value the party has not learned, in any case", () => {
    expect(codes("She hides THE CELLAR KEY.")).toEqual([
      "SECRET_VALUE:the cellar key",
    ]);
  });
  it("names a GM-only sentence repeated, or a run of its words", () => {
    expect(
      codes(
        "She took the bell's clapper so the bell could not ring the alarm.",
      ),
    ).toEqual([
      "GM_ONLY_TEXT:She took the bell's clapper so the bell could not ring the alarm.",
    ]);
    expect(
      codes(
        `"I took the bell's clapper so the bell could ring no more," she whispers.`,
      ).length,
    ).toBe(1);
  });
  it("leaves a short GM-only sentence and a short run of words alone", () => {
    expect(GM_TEXT_MIN).toBeGreaterThan(3);
    expect(codes("Short one.")).toEqual([]);
    expect(codes("She took the clapper away.")).toEqual([]);
    expect(GM_TEXT_RUN).toBeGreaterThan(3);
  });
  it("passes a secret value the party has learned", () => {
    const learned: Claim = {
      ...told("hooded-pilgrim", "x"),
      about: { kind: "fact", id: "hooded-pilgrim#carries" },
      secret: true,
      valued: nameStamp("the cellar key"),
    };
    delete (learned as { named?: string }).named;
    expect(codes("She hides the cellar key.", [learned])).toEqual([]);
  });
  it("reads a GM-only sentence by its words, at either end of the draft and of the sentence", () => {
    const exactly = (n: number) =>
      "She took the bell's clapper so the bell could not ring the alarm."
        .split(/\W+/)
        .slice(0, n)
        .join(" ");
    // the run is GM_TEXT_RUN words, and a draft that is only that run counts
    expect(codes(exactly(GM_TEXT_RUN))).toHaveLength(1);
    expect(codes(`Then ${exactly(GM_TEXT_RUN)}`)).toHaveLength(1);
    expect(codes(exactly(GM_TEXT_RUN - 1))).toEqual([]);
    // a run from the end of the sentence
    expect(codes("could not ring the alarm, it said, not the alarm")).toEqual(
      [],
    );
    expect(codes("so the bell could not ring the alarm")).toHaveLength(1);
  });
  it("reads a sentence of GM-only text as it stands after a line break or accents", () => {
    expect(
      codes("Elle: SHÉ took the bell’s clapper so the bell could not"),
    ).toHaveLength(1);
    expect(
      codes("a few words.\nShe took the bell's clapper so the bell"),
    ).toHaveLength(1);
  });
  it("reads a GM-only sentence of exactly the shortest length, and never a number secret", () => {
    expect(GM_TEXT_MIN).toBe(4);
    expect(codes("Nobody knows the way.")).toEqual([
      "GM_ONLY_TEXT:Nobody knows the way.",
    ]);
    expect(codes("Nobody knows.")).toEqual([]);
    expect(codes("She says 4417.")).toEqual([]);
  });
  it("keeps a name word apart from the whole name and flags each alias on its own", () => {
    expect(codes("Sister Ide and Old Marrow")).toEqual([
      "HIDDEN_NAME:Sister Ide",
      "HIDDEN_NAME:Old Marrow",
    ]);
    expect(codes("Marrow")).toEqual(["HIDDEN_NAME:Marrow"]);
  });
  it("is clean around the shown-as, and flags a hidden name wherever it stands (property)", () => {
    const plain = fc
      .array(
        fc.constantFrom("the", "fire", "burns", "low", "and", "rain", "falls"),
        {
          maxLength: 8,
        },
      )
      .map((w) => w.join(" "));
    fc.assert(
      fc.property(plain, plain, (a, b) => {
        expect(vet(`${a} a hooded pilgrim ${b}`)).toEqual([]);
        expect(codes(`${a}, Sister Ide ${b}`)).toEqual([
          "HIDDEN_NAME:Sister Ide",
        ]);
      }),
    );
  });
});

describe("vetNarration agrees with the party view (#168 review)", () => {
  const kept = (kind: string, id: string, name: string, shownAs: string) =>
    `---\nbardo: ${kind}\nid: ${id}\nname: "${name}"\nshown_as: "${shownAs}"\n---\n`;
  const lensOf = (texts: readonly string[]) => {
    const entities = new Map(
      [ODA, INN, ...texts].map((t) => {
        const e = entity(t);
        return [e.header.id, e] as const;
      }),
    );
    const lens = makeLens(
      { kind: "party" },
      {
        config: { ...defaultConfig("T"), party: ["oda"] },
        entities,
        claims: [],
      },
    );
    return { entities, lens };
  };
  /** vet flags the draft exactly when the party view would change it. */
  const agrees = (texts: readonly string[], draft: string) => {
    const { entities, lens } = lensOf(texts);
    const flagged = vetNarration(draft, lens, entities);
    expect(flagged.length > 0, draft).toBe(lens.redact(draft) !== draft);
    return flagged.map((f) => f.found);
  };
  const pilgrim = (shownAs: string) =>
    kept("npc", "hooded-pilgrim", "Sister Ide", shownAs);

  it("keeps a word of the name that the shown-as holds", () => {
    const t = [pilgrim("a sister of the grey order")];
    expect(agrees(t, "A sister of the grey order nods.")).toEqual([]);
    expect(agrees(t, "Sister Ide nods.")).toEqual(["Sister Ide"]);
    expect(agrees(t, "Ide, a sister of the grey order, nods.")).toEqual([
      "Ide",
    ]);
  });
  it("keeps the word of a hidden place and a hidden faction its shown-as holds", () => {
    const place = [
      kept("place", "ruin", "Saint Orrin's Chapel", "a ruined chapel"),
    ];
    expect(agrees(place, "The ruined chapel lies north.")).toEqual([]);
    expect(agrees(place, "Saint Orrin's Chapel lies north.")).toEqual([
      "Saint Orrin's Chapel",
    ]);
    const faction = [
      kept(
        "faction",
        "ash-hand",
        "Order of the Ash Hand",
        "a grey brotherhood",
      ),
    ];
    expect(agrees(faction, "A grey brotherhood watches.")).toEqual([]);
    expect(agrees(faction, "The Ash Hand watches.")).toEqual(["Ash", "Hand"]);
    expect(agrees(faction, "The Order of the Ash Hand watches.")).toEqual([
      "Order of the Ash Hand",
    ]);
  });
  it("reads a possessive and a plural as the view does", () => {
    const t = [pilgrim("a hooded pilgrim")];
    for (const draft of [
      "Ide's staff leans there.",
      "Ide’s staff leans there.",
      "Sister Ide’s staff leans there.",
      "The Ides gather.",
      "Two Sisters wait.",
      "A hooded pilgrim's staff leans there.",
    ])
      agrees(t, draft);
  });
});

describe("vetNarration reads each entity and sentence as it stands (mutation)", () => {
  const build = (texts: readonly string[], claims: readonly Claim[] = []) => {
    const entities = new Map(
      [ODA, INN, ...texts].map((t) => {
        const e = entity(t);
        return [e.header.id, e] as const;
      }),
    );
    const lens = makeLens(
      { kind: "party" },
      {
        config: { ...defaultConfig("T"), party: ["oda"] },
        entities,
        claims,
      },
    );
    return (draft: string) => vetNarration(draft, lens, entities);
  };
  const card = (id: string, name: string, extra = "", body = "") =>
    `---\nbardo: npc\nid: ${id}\nname: "${name}"\n${extra}---\n${body}`;

  it("flags a hidden name as the entity that hides it, never one that shows nothing", () => {
    const run = build([
      card("a", "Marrow", 'shown_as: "a pilgrim"\n'),
      card("b", "Marrow"),
    ]);
    expect(run("Marrow nods.").map((f) => f.id)).toEqual(["a"]);
  });
  it("skips an entity whose name the party has learned, though another hides the same name", () => {
    const run = build(
      [
        card("a", "Marrow", 'shown_as: "a pilgrim"\n'),
        card("c", "Marrow", 'shown_as: "a monk"\n'),
      ],
      [told("c", "Marrow")],
    );
    expect(run("Marrow nods.").map((f) => f.id)).toEqual(["a"]);
  });
  it("keeps a name word apart from words of nothing: an entity without aliases adds no term", () => {
    const run = build([card("a", "Here", 'shown_as: "a pilgrim"\n')]);
    expect(run("Stryker was here.").map((f) => f.found)).toEqual(["Here"]);
    expect(run("Here he comes.").map((f) => f.found)).toEqual(["Here"]);
  });
  it("passes a learned secret value even beside a hidden name in the same clause", () => {
    const learned: Claim = {
      ...told("hooded-pilgrim", "x"),
      about: { kind: "fact", id: "hooded-pilgrim#carries" },
      secret: true,
      valued: nameStamp("the cellar key"),
    };
    delete (learned as { named?: string }).named;
    expect(codes("Sister Ide hides the cellar key.", [learned])).toEqual([
      "HIDDEN_NAME:Sister Ide",
    ]);
  });
  it("starts each entity with nothing reported", () => {
    const run = build([
      card("a", "Here", 'shown_as: "a pilgrim"\n'),
      card("b", "Wasp", 'shown_as: "a hornet"\n'),
    ]);
    expect(run("Here comes Wasp.").map((f) => f.found)).toEqual([
      "Here",
      "Wasp",
    ]);
  });
  it("reads a GM-only run through an accented word, and shows the sentence trimmed", () => {
    expect(codes("she took thé bell's clapper so")).toHaveLength(1);
    const run = build([
      card(
        "g",
        "Gate",
        "",
        "\n## GM only\n\nFirst line here\n    Indented sentence goes here now.\n",
      ),
    ]);
    expect(run("Indented sentence goes here now").map((f) => f.found)).toEqual([
      "Indented sentence goes here now.",
    ]);
  });
});
