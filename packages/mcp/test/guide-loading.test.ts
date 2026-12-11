import { expect, it } from "vitest";
import {
  agentsGuide,
  skillGuide,
  withoutHardRules,
} from "../../cli/src/templates/guide.ts";
import { instructions } from "../src/server.ts";

const bytes = (s: string) => Buffer.byteLength(s);
const core = agentsGuide("Camp", []);
const rest = withoutHardRules(core);
const paths = {
  "AGENTS.md alone": core,
  "skill, then bardo guide --without-hard-rules": skillGuide() + rest,
  "MCP instructions, then the guide without the hard rules":
    instructions + rest,
};

it("every path loads the hard rules once", () => {
  for (const [name, text] of Object.entries(paths)) {
    expect(text.split("## Hard rules").length - 1, name).toBe(1);
    expect(
      text.split("Never invent a dice result or a rule.").length - 1,
      name,
    ).toBe(1);
  }
});

const LOADED: Record<keyof typeof paths, number> = {
  "AGENTS.md alone": 15243,
  "skill, then bardo guide --without-hard-rules": 17410,
  "MCP instructions, then the guide without the hard rules": 16338,
};

it("loads no more bytes than recorded: growth is a decision, so raise a number only on purpose", () => {
  for (const [name, text] of Object.entries(paths))
    expect(bytes(text), name).toBeLessThanOrEqual(
      LOADED[name as keyof typeof paths],
    );
});
