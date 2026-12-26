import { expect, it } from "vitest";
import {
  agentsGuide,
  withoutHardRules,
} from "../../cli/src/templates/guide.ts";
import { skills } from "../../cli/src/templates/skills.ts";
import { instructions } from "../src/server.ts";

const bytes = (s: string) => Buffer.byteLength(s);
const core = agentsGuide("Camp", []);
const rest = withoutHardRules(core);
const skill = skills()[0]?.text ?? "";
const step2 = /^3\. [\s\S]*?run `(bardo guide[^`]*)`/m.exec(skill)?.[1];
const guideOutput = (command: string) =>
  command.includes("--without-hard-rules") ? rest : core;
const paths = {
  "AGENTS.md alone": core,
  "skill, then bardo guide --without-hard-rules":
    skill + guideOutput(step2 ?? ""),
  "MCP instructions, then the guide without the hard rules":
    instructions + rest,
};

it("the skill's step 3 asks for the guide without the hard rules", () => {
  expect(step2).toBe("bardo guide --without-hard-rules");
});

it("every path loads the hard rules once", () => {
  for (const [name, text] of Object.entries(paths)) {
    expect(text.split("## Hard rules").length - 1, name).toBe(1);
    expect(
      text.split("Never invent a dice result or a rule").length - 1,
      name,
    ).toBe(1);
  }
});

const LOADED: Record<keyof typeof paths, number> = {
  "AGENTS.md alone": 14501,
  "skill, then bardo guide --without-hard-rules": 17410,
  "MCP instructions, then the guide without the hard rules": 15578,
};

it("loads no more bytes than recorded: growth is a decision, so raise a number only on purpose", () => {
  for (const [name, text] of Object.entries(paths))
    expect(bytes(text), name).toBeLessThanOrEqual(
      LOADED[name as keyof typeof paths],
    );
});
