import { describe, expect, it } from "vitest";
import { limitsUnreadableLine } from "../src/safety/limits.ts";

describe("an unreadable limits file", () => {
  it("still shows the session-zero line when only a veil holds the same words", () => {
    const text = limitsUnreadableLine(
      [{ id: 1, kind: "veil", text: "spiders" }],
      { id: 1, kind: "line", text: "spiders" },
    );
    expect(text).toContain("the session-zero answer: spiders");
  });
});
