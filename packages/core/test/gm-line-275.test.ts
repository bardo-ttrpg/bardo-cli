// Issue #275: a GM log line names an entity the event references by what the view calls it, at read
// time. An event that holds a name with no reference to it (written before Bardo stored the id) is
// left as written: that limit is pinned here.
import { describe, expect, it } from "vitest";
import { type EventLine, gmLine, type Lens } from "../src/index.ts";

const lens = (view: "gm" | "party") =>
  ({
    view,
    display: (id: string) => ({
      name: id === "ide" ? "a hooded pilgrim" : "Wren",
    }),
  }) as unknown as Lens;
const entities = new Map([
  ["ide", { header: { name: "Sister Ide" } }],
  ["wren", { header: { name: "Wren" } }],
]);
const event = (data: Record<string, unknown>) =>
  ({ command: "bond", data }) as unknown as EventLine;
const LINE = "Sister Ide is now hostile to Wren";

describe("gmLine", () => {
  it("writes a referenced entity by its shown-as, whole names only", () => {
    expect(gmLine(lens("gm"), event({ who: "ide" }), LINE, entities)).toBe(
      "a hooded pilgrim is now hostile to Wren",
    );
    expect(
      gmLine(
        lens("gm"),
        event({ who: "ide" }),
        "Sister Idea, Sister Ide.",
        entities,
      ),
    ).toBe("Sister Idea, a hooded pilgrim.");
  });

  it("leaves a name the event holds no reference to as written", () => {
    expect(gmLine(lens("gm"), event({}), LINE, entities)).toBe(LINE);
    expect(gmLine(lens("gm"), event({ who: "gone" }), LINE, entities)).toBe(
      LINE,
    );
  });

  it("changes nothing without entities, and nothing in a player view", () => {
    expect(gmLine(lens("gm"), event({ who: "ide" }), LINE, undefined)).toBe(
      LINE,
    );
    expect(gmLine(lens("party"), event({ who: "ide" }), LINE, entities)).toBe(
      LINE,
    );
  });
});
