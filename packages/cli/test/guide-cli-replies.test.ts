// Issue #205: the guide keeps the trigger and the boundary of each procedure the CLI prints in
// full when it applies, and leaves the procedure to the reply. These pins keep the two from
// drifting: each reply still carries the procedure the guide no longer repeats.
import { afterAll, describe, expect, it } from "vitest";
import {
  agentsGuide,
  coreHardRules,
  guideTopic,
} from "../src/templates/guide.ts";
import { bardoBin, cleanup, copyExample } from "./helpers.ts";

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) cleanup(d);
});
const fresh = () => {
  const dir = copyExample();
  dirs.push(dir);
  expect(bardoBin(dir, ["setup", "done"]).code).toBe(0);
  return dir;
};

describe("what the CLI prints when a procedure applies", () => {
  it("bardo pause: stop, check in, rewind or skip, add a limit, resume", () => {
    const r = bardoBin(fresh(), ["pause"]);
    for (const part of [
      "Stop the scene now",
      "do not ask anyone to explain why",
      "Check in with the players",
      "bardo undo --gm",
      "bardo limits add",
      "bardo resume",
    ])
      expect(r.stdout, part).toContain(part);
  });
  it("a paused game refuses a change with PAUSED and a hint", () => {
    const dir = fresh();
    bardoBin(dir, ["pause"]);
    const r = bardoBin(dir, ["record", "Something happened."]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("PAUSED");
    expect(r.stderr).toContain("hint:");
  });
  it("a second roll with nothing between warns REROLL and a roll without a reason warns ROLL_WITHOUT_REASON", () => {
    const dir = fresh();
    bardoBin(dir, ["roll", "2d6", "--who", "wren"]);
    const second = bardoBin(dir, ["roll", "2d6", "--who", "wren"]);
    expect(second.stdout).toContain("warning ROLL_WITHOUT_REASON");
    expect(second.stdout).toContain("warning REROLL");
    expect(second.stdout).toContain("Narrate the first result");
    expect(bardoBin(dir, ["check"]).stdout).toContain("REROLL");
  });
  it("bardo rules add and a roll on the draft: show the rule, ask, approve only after a yes", () => {
    const dir = fresh();
    const add = bardoBin(dir, [
      "rules",
      "add",
      "probe",
      "--roll",
      "2d6",
      "--band",
      "10+:hit,7-9:part",
      "--band=-6:miss",
    ]);
    expect(add.stdout).toContain(
      'Show the player this exact rule and ask "use this rule?"; run bardo rules approve probe only after a yes',
    );
    const roll = bardoBin(dir, ["roll", "--check", "probe", "--who", "wren"]);
    expect(roll.code).toBe(2);
    expect(roll.stderr).toContain("CHECK_NOT_APPROVED");
    expect(roll.stderr).toContain('ask "use this rule?"');
    expect(roll.stderr).toContain("only after a yes");
  });
  it("bardo check --accept prints the report before it adopts", () => {
    const r = bardoBin(fresh(), ["check", "--accept"]);
    expect(r.stdout).toMatch(/^check: \d+ error\(s\), \d+ warning\(s\)/);
    expect(r.stdout).toContain("Accepted");
  });
});

describe("what the guide keeps", () => {
  const core = agentsGuide("X", []);
  it("the trigger for a pause, once, in hard rule 5", () => {
    expect(coreHardRules).toContain("run `bardo pause` at once");
    expect(core.split("run `bardo pause` at once").length - 1).toBe(1);
    expect(core).not.toContain("Check in with every player");
    expect(guideTopic("safety", []) ?? "").not.toContain("check in with every");
  });
  it("the approval boundary, once, in hard rule 2", () => {
    expect(core.split("Run `bardo rules approve").length - 1).toBe(0);
    expect(core).not.toContain("Never approve on the player's behalf");
    expect(coreHardRules).toContain("never approve one for them");
  });
  it("the baseline rule for hand edits, which no reply says", () => {
    expect(guideTopic("building", []) ?? "").toContain(
      "are adopted as they are by that first change",
    );
  });
});
