// A player view is handed a namer that holds only what it reads names with, never the whole lens
// (ADR 0007): the runtime object, not only its type.
import { expect, it } from "vitest";
import { Namer } from "../src/playerView/history.ts";

it("holds the three naming functions and nothing else of the lens", () => {
  const whole = {
    display: (id: string) => ({ id, name: id }),
    redact: (t: string) => t,
    textName: (id: string) => id,
    knows: () => true,
  };
  const namer = Namer.of(whole);
  expect(Object.keys(namer).sort()).toEqual(["display", "redact", "textName"]);
  expect(namer.redact("a")).toBe("a");
});
