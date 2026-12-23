import { expect, it } from "vitest";
import { classifyCommand } from "../src/streams.ts";

it("does not let a comment's --gm hide a player call", () => {
  expect(classifyCommand("bardo scene # --gm")).toBe("player");
});
