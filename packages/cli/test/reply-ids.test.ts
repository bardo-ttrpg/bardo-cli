import { describe, expect, it } from "vitest";
import { type Numbering, ownIds, viewOf } from "./reply-ids.ts";

// the campaign made r-1..r-4 and ev-1..ev-3; the view saw r-2, r-4 (as r-1, r-2) and ev-2 (as ev-1)
const printed = new Map([
  ["r-2", "r-1"],
  ["r-4", "r-2"],
  ["ev-2", "ev-1"],
]);
const real = new Set(["r-1", "r-2", "r-3", "r-4", "ev-1", "ev-2", "ev-3"]);
const numbering: Numbering = {
  real,
  shown: (id) => printed.get(id) ?? (id.startsWith("ev-") ? "ev-0" : "r-0"),
  image: new Set(
    [...real].map(
      (id) => printed.get(id) ?? (id.startsWith("ev-") ? "ev-0" : "r-0"),
    ),
  ),
};

describe("the reply id guard", () => {
  it("names the path of an id shown by the campaign's own number", () => {
    const found = ownIds(
      { data: { rolls: [{ id: "r-4" }] }, text: "see ev-3" },
      numbering,
    );
    expect(found).toEqual([
      "reply.data.rolls[0].id: r-4 (the view prints r-2)",
      "reply.text: ev-3 (the view prints ev-0)",
    ]);
  });
  it("passes ids the view printed, and text that only looks like an id", () => {
    expect(
      ownIds(
        { data: { id: "r-2" }, text: "r-1 and ev-1, r-9, nr-3, r-4x" },
        numbering,
      ),
    ).toEqual([]);
  });
  it("reads --gm and --gm-reply as the campaign's own view", () => {
    expect(viewOf(["roll", "--gm"])).toBeNull();
    expect(viewOf(["history", "--gm-reply"])).toBeNull();
    expect(viewOf(["history", "--as", "mira"])).toEqual({ as: "mira" });
    expect(viewOf(["history", "--as=mira"])).toEqual({ as: "mira" });
    expect(viewOf(["brief", "--for", "mira"])).toEqual({ as: "mira" });
    expect(viewOf(["clock", "--for", "10m"])).toEqual({ as: undefined });
    expect(viewOf(["scene", "--gm=false"])).toEqual({ as: undefined });
  });
});
