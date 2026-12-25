// Issue #66, step B: a word of a multi-word hidden name is hidden where it is written as a name,
// a name two entities share (or one the view knows as another's) reads [hidden], never one's
// disguise, and add and check warn about a hidden name that is an ordinary word of the campaign.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { type AddInput, decideAdd } from "../src/commands/add.ts";
import { checkCampaign } from "../src/commands/check.ts";
import { parseEntityFile } from "../src/entity/entityFile.ts";
import { isRefusal } from "../src/errors.ts";
import { sha256Hex } from "../src/hash.ts";
import { type Claim, nameStamp } from "../src/knowledge/knowledge.ts";
import { type DiceLine, type EventLine, parseLog } from "../src/log/events.ts";
import { resolveNames } from "../src/sight/sight.ts";
import { HIDDEN, makeLens, nameInShownAs } from "../src/views/lens.ts";
import type { Entity } from "../src/world.ts";

const entity = (text: string): Entity => {
  const { header, body } = parseEntityFile(text);
  if (!header) throw new Error("no header");
  return { path: `${header.kind}s/${header.id}.md`, header, body };
};
const npc = (id: string, name: string, shownAs?: string) =>
  `---\nbardo: npc\nid: ${id}\nname: "${name}"\n${shownAs === undefined ? "" : `shown_as: "${shownAs}"\n`}at: road\n---\n`;
const ODA = '---\nbardo: character\nid: oda\nname: "Oda"\nat: road\n---\n';
const ROAD = '---\nbardo: place\nid: road\nname: "Road"\n---\n';
const world = (texts: readonly string[], claims: readonly Claim[] = []) => ({
  config: { ...defaultConfig("T"), party: ["oda"] },
  entities: new Map(
    [ODA, ROAD, ...texts].map((t) => {
      const e = entity(t);
      return [e.header.id, e] as const;
    }),
  ),
  claims,
});
const party = (texts: readonly string[], claims: readonly Claim[] = []) =>
  makeLens({ kind: "party" }, world(texts, claims));
/** What a view reads of text it saw then: tokenized as the sight keeps it, read back now. */
const readBack = (lens: ReturnType<typeof party>, text: string) =>
  lens.redact(resolveNames(lens.tokenize(text), lens));

describe("a word of a multi-word hidden name (issue #66)", () => {
  const lens = party([npc("one-eyed-guard", "Mara Vell", "a one-eyed guard")]);
  it("is hidden where it is written as a name, never shown as the disguise", () => {
    const said = "Mara Vell nods; Mara waves; Vell grins.";
    const shown = `a one-eyed guard nods; ${HIDDEN} waves; ${HIDDEN} grins.`;
    expect(lens.redact(said)).toBe(shown);
    expect(readBack(lens, said)).toBe(shown);
    expect(lens.redact("MARA waves.")).toBe(`${HIDDEN} waves.`);
  });
  it("is left alone in lower case, as an ordinary word", () => {
    expect(lens.redact("a vell of mist")).toBe("a vell of mist");
  });
  it("is refused in its own shown-as, as the whole name is", () => {
    expect(
      nameInShownAs({ name: "Tamsin Hale", shownAs: "a woman named Tamsin" }),
    ).toBe(true);
    expect(
      nameInShownAs({ name: "Tamsin Hale", shownAs: "a hale old woman" }),
    ).toBe(false);
  });
  it("is the viewer's to read once the name is learned", () => {
    const claim: Claim = {
      id: "k_oda",
      holder: "oda",
      about: { kind: "name", id: "one-eyed-guard" },
      mode: "told",
      aware: true,
      state: "active",
      source: { kind: "event", ref: "ev-1" },
      sourceRevision: 1,
      at: 1,
      secret: false,
      named: nameStamp("Mara Vell"),
    };
    const knowing = party(
      [npc("one-eyed-guard", "Mara Vell", "a one-eyed guard")],
      [claim],
    );
    expect(knowing.redact("Mara waves.")).toBe("Mara waves.");
  });
});

describe("a hidden name another entity also has (issue #66)", () => {
  it("reads [hidden] when two hidden entities share it, never either disguise", () => {
    const lens = party([
      npc("hooded-pilgrim", "Ide", "a hooded pilgrim"),
      npc("beggar", "Ide", "a beggar"),
    ]);
    const said = "She says her name is Ide.";
    expect(lens.redact(said)).toBe(`She says her name is ${HIDDEN}.`);
    expect(readBack(lens, said)).toBe(`She says her name is ${HIDDEN}.`);
  });
  it("reads [hidden] when the view knows another entity by that name", () => {
    const lens = party([
      npc("cloaked-rider", "Salt", "a cloaked rider"),
      '---\nbardo: thing\nid: salt-e43\nname: "Salt"\nat: oda\n---\n',
    ]);
    expect(lens.display("salt-e43").name).toBe(HIDDEN);
    expect(lens.redact("Salt nods.")).toBe(`${HIDDEN} nods.`);
  });
  it("leaves a known name that holds it alone, and reads [hidden] for it on its own", () => {
    const lens = party([
      '---\nbardo: place\nid: lantern-inn\nname: "The Lantern Inn"\n---\n',
      npc("barmaid", "Inn", "a barmaid"),
    ]);
    expect(lens.redact("We rest at The Lantern Inn [lantern-inn].")).toBe(
      "We rest at The Lantern Inn [lantern-inn].",
    );
    expect(lens.redact("We rest at the Inn.")).toBe(
      `We rest at the ${HIDDEN}.`,
    );
    expect(lens.display("lantern-inn")).toEqual({
      id: "lantern-inn",
      name: "The Lantern Inn",
    });
  });
});

describe("no view shows a disguise where the prose did not name its NPC (property, issue #66)", () => {
  // Names drawn from ordinary words; prose of those words in lower case, the known names as they
  // are written, each word of a name written as a name, and whole names. A sentence that begins
  // with an ordinary word that is a hidden name still reads as the disguise (SECURITY.md), so the
  // prose's sentences begin with a lower-case word.
  const WORDS = ["will", "salt", "inn", "rain", "mara", "vell", "grey", "hope"];
  const DISGUISES = ["a hooded figure", "a limping beggar", "a silent monk"];
  const title = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  const nameArb = fc
    .array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 2 })
    .map((ws) => ws.map(title).join(" "));
  const wordsOf = (n: string) => n.split(" ");
  it("holds for redacted text and text read back from a sight", () => {
    fc.assert(
      fc.property(
        fc.array(nameArb, { minLength: 1, maxLength: 3 }),
        fc.array(nameArb, { maxLength: 2 }),
        fc.array(
          fc.oneof(
            fc.constantFrom(...WORDS),
            fc.constantFrom(...WORDS).map(title),
            fc.nat(5).map((i) => ({ npc: i })),
            fc.nat(5).map((i) => ({ known: i })),
          ),
          { maxLength: 10 },
        ),
        (hidden, known, parts) => {
          const npcs = hidden.map((n, i) => ({
            id: `stranger-${i}`,
            name: n,
            shownAs: DISGUISES[i] ?? "a hooded figure",
          }));
          const lens = party([
            ...npcs.map((n) => npc(n.id, n.name, n.shownAs)),
            ...known.map(
              (n, i) => `---\nbardo: place\nid: spot-${i}\nname: "${n}"\n---\n`,
            ),
          ]);
          const words = parts.map((p) =>
            typeof p === "string"
              ? p
              : "npc" in p
                ? (npcs[p.npc % npcs.length]?.name ?? "")
                : (known[p.known % Math.max(1, known.length)] ?? ""),
          );
          const prose = `then ${words.join(" ")} .`;
          const knownWords = new Set(known.flatMap(wordsOf));
          // a disguise may show only where the prose writes that NPC's whole name as a name, and
          // the name is that NPC's alone: no other NPC hides behind it, or behind a name it is a
          // word of, under another disguise, and no known name is it or holds it
          const ownName = (i: number) => {
            const n = npcs[i]?.name ?? "";
            return (
              // a doubled or wrapped space is one space of a name
              ` ${words.join(" ").replace(/\s+/g, " ")} `.includes(` ${n} `) &&
              !knownWords.has(n) &&
              !known.includes(n) &&
              !npcs.some(
                (o, j) =>
                  j !== i &&
                  o.shownAs !== npcs[i]?.shownAs &&
                  (o.name === n || wordsOf(o.name).includes(n)),
              )
            );
          };
          for (const out of [lens.redact(prose), readBack(lens, prose)]) {
            npcs.forEach((n, i) => {
              // a disguise two of them share names neither
              if (npcs.some((o, j) => j !== i && o.shownAs === n.shownAs))
                return;
              if (out.includes(n.shownAs))
                expect(ownName(i), `${prose} -> ${out}`).toBe(true);
            });
            // no word of a hidden name shows written as a name, but in a known name that holds it
            // or as a word of a known name
            let rest = ` ${out} `;
            for (const k of [...known].sort((a, b) => b.length - a.length))
              rest = rest.replaceAll(` ${k} `, " ");
            for (const w of npcs.flatMap((n) => wordsOf(n.name)))
              if (!knownWords.has(w))
                expect(rest.split(/[ .]/), `${prose} -> ${out}`).not.toContain(
                  w,
                );
          }
        },
      ),
      { numRuns: 400 },
    );
  });
});

describe("add and check warn about a hidden name the campaign uses (issue #66)", () => {
  const ctx = {
    seq: 4,
    ts: "2026-11-20T10:00:00.000Z",
    today: "2026-11-20",
    secret: () => "",
    minute: 0,
  };
  const add = (input: AddInput, texts: readonly string[]) => {
    const w = world(texts);
    const p = decideAdd(
      input,
      { config: w.config, entities: w.entities, paths: new Set() },
      ctx,
    );
    if (isRefusal(p)) throw new Error(p.message);
    return p.warnings.map((x) => x.code);
  };
  const thing =
    '---\nbardo: thing\nid: salt-e43\nname: "Salt"\nat: oda\n---\nA sack of salt.\n';
  it("add warns when the name is another entity's name, or a word in lower case of the campaign's text", () => {
    const salt = { kind: "npc", name: "Salt", shownAs: "a cloaked rider" };
    expect(add(salt as AddInput, [thing])).toEqual(["HIDDEN_NAME_COMMON"]);
    expect(
      add({ kind: "npc", name: "Will", shownAs: "a grey stranger" }, [
        `${ROAD.replace("id: road", "id: lane").replace('"Road"', '"Lane"')}Oda will wait here.\n`,
      ]),
    ).toEqual(["HIDDEN_NAME_COMMON"]);
    expect(
      add({ kind: "npc", name: "Mara Vell", shownAs: "a one-eyed guard" }, [
        npc("sailor", "Vell Dunmore"),
      ]),
    ).toEqual(["HIDDEN_NAME_COMMON"]);
    expect(
      add({ kind: "npc", name: "Quillon", shownAs: "a hooded pilgrim" }, [
        thing,
      ]),
    ).toEqual([]);
  });
  it("add warns when another entity hides behind the same name", () => {
    expect(
      add({ kind: "npc", name: "Ide", shownAs: "a beggar" }, [
        npc("hooded-pilgrim", "Ide", "a hooded pilgrim"),
      ]),
    ).toEqual(["HIDDEN_NAME_SHARED"]);
  });
  it("add warns when a new entity's name is a hidden name", () => {
    expect(
      add({ kind: "thing", name: "Salt", at: "oda" }, [
        npc("cloaked-rider", "Salt", "a cloaked rider"),
      ]),
    ).toEqual(["HIDDEN_NAME_COMMON"]);
  });
  it("check --gm warns on each such file, from the campaign's text and log; a party's check names none", () => {
    const file = (path: string, text: string) => ({
      path,
      text,
      hash: sha256Hex(text),
    });
    const event = JSON.stringify({
      v: 1,
      seq: 1,
      id: "ev-1",
      ts: "",
      minute: 0,
      command: "record",
      summary: "Oda says she will wait for the mule.",
      data: {},
      files: [],
      rolls: [],
      undoes: null,
      undoable: true,
    });
    const report = (gm: boolean) =>
      checkCampaign({
        gm,
        configText: JSON.stringify({
          bardo: 1,
          name: "T",
          party: ["oda"],
          dice: null,
          style: { tone: null, narration: null },
        }),
        files: [
          file("characters/oda.md", ODA),
          file("places/road.md", ROAD),
          file(
            "npcs/grey-stranger.md",
            npc("grey-stranger", "Will", "a stranger"),
          ),
          file(
            "npcs/hooded-pilgrim.md",
            npc("hooded-pilgrim", "Ide", "a pilgrim"),
          ),
          file("npcs/beggar.md", npc("beggar", "Ide", "a beggar")),
          file("npcs/quiet.md", npc("quiet", "Quillon", "a quiet man")),
        ],
        events: parseLog<EventLine>(event, (l) => JSON.parse(l) as EventLine),
        dice: parseLog<DiceLine>("", () => null),
      });
    const r = report(true);
    const at = (code: string) =>
      r.warnings
        .filter((w) => w.code === code)
        .map((w) => w.path)
        .sort();
    expect(at("HIDDEN_NAME_COMMON")).toEqual(["npcs/grey-stranger.md"]);
    expect(at("HIDDEN_NAME_SHARED")).toEqual([
      "npcs/beggar.md",
      "npcs/hooded-pilgrim.md",
    ]);
    // the party's view says nothing of it: that would tell two disguises share a name
    const party = report(false).warnings.filter((w) =>
      w.code.startsWith("HIDDEN_NAME"),
    );
    expect(party).toEqual([]);
  });
});
