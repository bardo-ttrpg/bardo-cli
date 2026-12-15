// Issue #275: a GM log line names an entity the event references by what the view calls it, at read
// time. An event that holds a name with no reference to it (written before Bardo stored the id) is
// left as written: that limit is pinned here, with the others (case, a name that is gone).
import { describe, expect, it } from "vitest";
import { type EventLine, gmLine, type Lens } from "../src/index.ts";

/** A --gm lens: `shown` maps an unlearned entity's id to its shown-as; any other shows its name. */
const view = (
  names: Record<string, string>,
  shown: Record<string, string>,
  kind: "gm" | "party" = "gm",
) => {
  const lens = {
    view: kind,
    display: (id: string) => ({ name: shown[id] ?? names[id] ?? id }),
  } as unknown as Lens;
  const entities = new Map(
    Object.entries(names).map(([id, name]) => [id, { header: { name } }]),
  );
  return { lens, entities };
};
const event = (data: Record<string, unknown>) =>
  ({ command: "bond", data }) as unknown as EventLine;
const line = (
  v: ReturnType<typeof view>,
  who: string[],
  text: string,
  kind?: "party",
) =>
  gmLine(
    kind ? { ...v.lens, view: kind } : v.lens,
    event({ who }),
    text,
    v.entities,
  );

describe("gmLine", () => {
  const base = view(
    { ide: "Sister Ide", wren: "Wren" },
    { ide: "a hooded pilgrim" },
  );

  it("writes a referenced entity by its shown-as, whole names only", () => {
    expect(line(base, ["ide"], "Sister Ide is now hostile to Wren")).toBe(
      "a hooded pilgrim is now hostile to Wren",
    );
    expect(line(base, ["ide"], "Sister Idea, Sister Ide.")).toBe(
      "Sister Idea, a hooded pilgrim.",
    );
  });

  it("leaves a name the event holds no reference to as written", () => {
    expect(gmLine(base.lens, event({}), "Sister Ide", base.entities)).toBe(
      "Sister Ide",
    );
    expect(line(base, ["gone"], "Sister Ide")).toBe("Sister Ide");
  });

  it("changes nothing without entities, and nothing in a player view", () => {
    expect(
      gmLine(base.lens, event({ who: ["ide"] }), "Sister Ide", undefined),
    ).toBe("Sister Ide");
    expect(line(base, ["ide"], "Sister Ide", "party")).toBe("Sister Ide");
  });

  it("a learned longer name that holds a hidden one is not garbled", () => {
    const v = view(
      { ide: "Ide", sister: "Sister Ide" },
      { ide: "a hooded pilgrim" },
    );
    expect(line(v, ["ide", "sister"], "Sister Ide met Ide")).toBe(
      "Sister Ide met a hooded pilgrim",
    );
  });

  it("a hyphenated or apostrophe name that holds a hidden one is not garbled", () => {
    const v = view(
      { anne: "Anne", am: "Anne-Marie", o: "O'Anne", q: "Anne’s Inn" },
      { anne: "a stranger" },
    );
    expect(line(v, ["anne", "am"], "Anne-Marie and Anne")).toBe(
      "Anne-Marie and a stranger",
    );
    expect(line(v, ["anne", "o"], "O'Anne and Anne")).toBe(
      "O'Anne and a stranger",
    );
    expect(line(v, ["anne"], "Anne’s Inn, Anne")).toBe(
      "Anne’s Inn, a stranger",
    );
  });

  it("an unreferenced place that holds a hidden name is not garbled", () => {
    const v = view({ bell: "Bell", place: "The Bell" }, { bell: "a ringer" });
    expect(line(v, ["bell"], "Bell went to The Bell")).toBe(
      "a ringer went to The Bell",
    );
  });

  it("a name with regex characters reads as written", () => {
    const v = view(
      { x: "Dr. X", ab: "A+B", bell: "(the) Bell", n: "Dr  X" },
      { x: "a doctor", ab: "a pair", bell: "a ringer" },
    );
    expect(line(v, ["x", "ab", "bell"], "Dr. X, A+B, (the) Bell, Dr  X")).toBe(
      "a doctor, a pair, a ringer, Dr  X",
    );
  });

  it("a shown-as that holds another real name is not replaced twice", () => {
    const v = view(
      { a: "Ide", b: "Wren" },
      { a: "Wren's friend", b: "a scout" },
    );
    expect(line(v, ["a", "b"], "Ide and Wren")).toBe(
      "Wren's friend and a scout",
    );
  });

  it("two entities with one real name lean to the shown-as", () => {
    const v = view({ a: "Bob", b: "Bob" }, { b: "a smith" });
    expect(line(v, ["a", "b"], "Bob waved")).toBe("a smith waved");
    expect(line(v, ["b", "a"], "Bob waved")).toBe("a smith waved");
  });

  it("matches the case as written: Ide, not IDE or ide", () => {
    expect(line(base, ["ide"], "SISTER IDE and sister ide")).toBe(
      "SISTER IDE and sister ide",
    );
  });
});
