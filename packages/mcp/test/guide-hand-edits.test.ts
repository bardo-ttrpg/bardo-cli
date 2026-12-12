// What the guide asks an agent to write or edit by hand, against what the MCP server tells the
// model it cannot do (#203): the server has no file tool, so each such file is named in GUIDE_HERE.
import { MODULE_IDS } from "@bardo/core";
import { describe, expect, it } from "vitest";
import { guideAll } from "../../cli/src/templates/guide.ts";
import { GUIDE_HERE } from "../src/server.ts";

const WRITE_OR_EDIT = /\b(?:writ|edit)\w*/i;
const CAMPAIGN_FILE = /`((?:rules|tables)\/[^`\s]*|bardo\.json|AGENTS\.md)`/g;

/** Each campaign file in backticks (`rules/…`, `tables/…`, `bardo.json`, `AGENTS.md`) on a guide line that says write or edit. */
const filesOnLinesThatSayWriteOrEdit = (guide: string) =>
  new Set(
    guide
      .split("\n")
      .filter((line) => WRITE_OR_EDIT.test(line))
      .flatMap((line) =>
        [...line.matchAll(CAMPAIGN_FILE)].flatMap((m) => m[1] ?? []),
      ),
  );

const named = (file: string) =>
  GUIDE_HERE.includes(file) ||
  [...file.matchAll(/\//g)].some((m) =>
    GUIDE_HERE.includes(file.slice(0, (m.index ?? 0) + 1)),
  );

describe("the guide's hand edits and GUIDE_HERE", () => {
  const files = filesOnLinesThatSayWriteOrEdit(
    guideAll("Tale", MODULE_IDS as string[]),
  );
  it("finds the files the guide asks to write", () => {
    expect([...files]).toEqual(
      expect.arrayContaining(["rules/world/pack.json", "tables/<id>.md"]),
    );
  });
  it("names each one, or a folder that holds it", () => {
    expect([...files].filter((f) => !named(f))).toEqual([]);
  });
});
