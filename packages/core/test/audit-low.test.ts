import { describe, expect, it } from "vitest";
import { exitSpec } from "../src/log/specs/coreEntities.ts";

describe("low audit findings", () => {
  it("words a hand-broken exit event without its broken fields", () => {
    const line = exitSpec.player?.({
      data: {
        action: "add",
        from: "the-inn",
        to: "the-mill",
        witnesses: [],
        exits: [{ minutes: "x", kind: 7 }],
      },
      witnessed: () => true,
      lens: { display: (id: string) => ({ name: id }) },
      e: { data: {} },
    } as never);
    expect(JSON.stringify(line)).not.toMatch(/undefined|x min|7/);
  });
});
