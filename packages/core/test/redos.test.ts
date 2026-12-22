// Each of these took seconds when its regular expression backtracked over a long run.
import { describe, expect, it } from "vitest";
import { SLOW } from "../../cli/test/slow.ts";
import { itemEntryIssue, readItemEntry } from "../src/commands/item.ts";
import { reasonKey } from "../src/log/events.ts";
import { seenReasonKey } from "../src/playerView/rerolls.ts";

const RUN = "\t".repeat(100_000);
const within = (run: () => unknown) => {
  const from = Date.now();
  run();
  expect(Date.now() - from).toBeLessThan(500 * SLOW);
};

describe("a long run of blanks takes linear time", () => {
  it.each([
    ["reasonKey", () => reasonKey(`a${RUN}b`)],
    ["seenReasonKey", () => seenReasonKey(`a${RUN}b`)],
    ["itemEntryIssue", () => itemEntryIssue(`x; value:a${RUN}b`)],
    ["readItemEntry", () => readItemEntry(`x; value:a${RUN}b`, "x")],
  ])("%s", (_, run) => within(run));
});
