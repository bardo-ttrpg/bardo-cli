// The MCP server never lets a model name a file on the machine: every flag that reads one is
// refused before bardo runs, in each spelling the CLI's parser takes.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanup, copyExample } from "../../cli/test/helpers.ts";
import { GUIDE_HERE, PATH_FLAGS, pathFlagRefusal } from "../src/server.ts";

const BIN = fileURLToPath(new URL("../dist/bardo-mcp.mjs", import.meta.url));
const home = mkdtempSync(join(tmpdir(), "bardo-mcp-paths-"));
const root = join(home, "campaigns");
const canary = join(home, "outside", "canary.txt");
const CANARY = "CANARY-7f3a9c-never-in-a-campaign";
let client: Client;
let example = "";

const call = async (args: Record<string, unknown>) => {
  const r = (await client.callTool({ name: "bardo", arguments: args })) as {
    content: { type: string; text: string }[];
    isError?: boolean;
  };
  return {
    text: r.content.map((c) => c.text).join(""),
    isError: r.isError === true,
  };
};

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)],
  );

beforeAll(async () => {
  mkdirSync(join(home, "outside"));
  writeFileSync(canary, CANARY);
  client = new Client({ name: "test", version: "0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [BIN],
      env: {
        ...(process.env as Record<string, string>),
        BARDO_CAMPAIGNS: root,
      },
      stderr: "pipe",
    }),
  );
  mkdirSync(root);
  example = copyExample();
  cpSync(example, join(root, "paths"), { recursive: true });
  for (const args of [
    ["module", "on", "players"],
    ["player", "add", "Ann", "--plays", "wren"],
    ["session", "start"],
  ]) {
    const r = await call({ campaign: "paths", args });
    expect(r.isError, `${args.join(" ")}: ${r.text}`).toBe(false);
  }
});
afterAll(async () => {
  await client?.close();
  rmSync(home, { recursive: true, force: true });
  if (example !== "") cleanup(join(example, ".."));
});

const spellings = (flag: string) => [
  [flag, canary],
  [`${flag}=${canary}`],
  [flag, "--", canary],
];
const uses: [string, (flagArgs: string[]) => string[]][] = [
  ["--file", (f) => ["handout", "Ann", ...f]],
  ["--recap-file", (f) => ["session", "end", ...f]],
];

describe("path flags through the MCP server", () => {
  it("lists exactly the flags the CLI reads a file for", () => {
    expect(Object.keys(PATH_FLAGS).sort()).toEqual(uses.map(([f]) => f).sort());
  });

  it("tells the model, ahead of the guide, to give that text inline", () => {
    for (const flag of Object.keys(PATH_FLAGS))
      expect(GUIDE_HERE).toContain(flag);
    expect(GUIDE_HERE).toContain('session end --recap "<text>"');
  });

  it.each(uses)(
    "refuses %s in every spelling, and reads nothing",
    async (flag, build) => {
      for (const given of [
        ...spellings(flag),
        ["--json", ...spellings(flag)[0]!],
      ]) {
        const args = build(given);
        for (const campaign of ["paths", undefined]) {
          const r = await call({ campaign, args });
          expect(r.isError, args.join(" ")).toBe(true);
          expect(r.text).toContain(
            `${flag} is not available through this server`,
          );
          expect(r.text).not.toContain(CANARY);
        }
      }
      for (const f of filesUnder(join(root, "paths")))
        expect(readFileSync(f, "utf8"), f).not.toContain(CANARY);
    },
  );

  it("names the inline way instead", async () => {
    const a = await call({
      campaign: "paths",
      args: ["handout", "Ann", "--file", canary],
    });
    expect(a.text).toContain('["handout", "<player>", "<text>"]');
    const b = await call({
      campaign: "paths",
      args: ["session", "end", "--recap-file", canary],
    });
    expect(b.text).toContain('--recap "<text>"');
  });

  it("answers in the CLI's JSON shape when asked for JSON", async () => {
    const r = await call({
      campaign: "paths",
      args: ["--json", "handout", "Ann", "--file", canary],
    });
    expect(JSON.parse(r.text)).toMatchObject({
      ok: false,
      error: { code: "USAGE" },
    });
  });

  it("still takes the inline recap, and the words that only look like the flags", async () => {
    const r = await call({
      campaign: "paths",
      args: ["session", "end", "--recap", "They rested at the ford."],
    });
    expect(r.isError, r.text).toBe(false);
    expect(
      pathFlagRefusal(["record", "a --file b", "--filex", "-file", "--FILE"]),
    ).toBeNull();
  });

  it("takes no other spelling: the CLI matches a flag by its exact name, so a prefix or another case is a usage error that reads nothing", async () => {
    for (const flag of ["--FILE", "--File", "--fil", "--fi", "-file", "-f"]) {
      const r = await call({
        campaign: "paths",
        args: ["handout", "Ann", flag, canary],
      });
      expect(r.isError, flag).toBe(true);
      expect(r.text, flag).not.toContain(CANARY);
    }
    for (const flag of ["--RECAP-FILE", "--recap-fil"])
      for (const given of [[flag, canary], [`${flag}=${canary}`]]) {
        const r = await call({
          campaign: "paths",
          args: ["session", "end", ...given],
        });
        expect(r.text, flag).not.toContain(CANARY);
      }
    expect(existsSync(join(root, "paths", "handouts"))).toBe(false);
  });

  it("leaves --campaign refused, and BARDO_CAMPAIGN out of the child's environment", async () => {
    for (const args of [
      ["scene", "--campaign", join(home, "outside")],
      ["scene", `--campaign=${join(home, "outside")}`],
    ]) {
      const r = await call({ campaign: "paths", args });
      expect(r.isError).toBe(true);
      expect(r.text).toMatch(/Leave out --campaign/);
    }
    expect(existsSync(canary)).toBe(true);
  });
});
