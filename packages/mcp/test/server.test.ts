// The MCP server, driven as a desktop app drives it: the SDK's client over stdio, against the
// built bin (pnpm build), with a campaigns folder of its own.
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { coreHardRules } from "../../cli/src/templates/guide.ts";
import { SLOW } from "../../cli/test/slow.ts";
import { budget } from "../../core/test/timing.ts";
import pkg from "../package.json" with { type: "json" };
import {
  bardoServer,
  campaignDir,
  GUIDE_HERE,
  HAND_EDIT_HERE,
  inTurn,
  KILL_AFTER_MS,
  MAX_OUTPUT,
  run,
  TIMEOUT_MS,
} from "../src/server.ts";

const BIN = fileURLToPath(new URL("../dist/bardo-mcp.mjs", import.meta.url));
const home = mkdtempSync(join(tmpdir(), "bardo-mcp-"));
const root = join(home, "campaigns");
let client: Client;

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

beforeAll(async () => {
  client = new Client({ name: "test", version: "0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [BIN],
      env: {
        ...(process.env as Record<string, string>),
        BARDO_CAMPAIGNS: root,
        // the server's own environment may name a campaign; a call's campaign must win
        BARDO_CAMPAIGN: join(home, "elsewhere"),
      },
      stderr: "pipe",
    }),
  );
});
afterAll(async () => {
  await client?.close();
  rmSync(home, { recursive: true, force: true });
});

describe("the Bardo MCP server", () => {
  it("names itself, and its instructions carry the guide's hard rules, never asking to read files", () => {
    expect(client.getServerVersion()).toMatchObject({
      name: "bardo",
      version: pkg.version,
    });
    const instructions = client.getInstructions() ?? "";
    // every rule word for word, but the shell advice (#72, #203): here there is no shell, no
    // file tools, and the server runs one call at a time
    const [before, rest] = coreHardRules.split(
      "\n   - Run each `bardo` command",
    );
    const after = rest?.slice(rest.indexOf("refuses.") + "refuses.".length);
    expect(instructions).toContain(before);
    expect(instructions).toContain(after);
    expect(instructions).not.toMatch(
      /your own file tools|shell loops|two at once|plain `bardo` commands/,
    );
    expect(instructions).toContain('`args: ["guide", "--without-hard-rules"]`');
  });
  // #72: the guide is written for an agent that can open the campaign's files; here it cannot
  it("prints the guide with a note that files cannot be opened here, and never tells the model to read them", async () => {
    const r = await call({ args: ["guide"] });
    expect(r.isError, r.text).toBe(false);
    expect(r.text.startsWith(GUIDE_HERE.trim())).toBe(true);
    expect(r.text).not.toMatch(
      /use your own tools for reading and listing files/,
    );
    expect(r.text).toContain("# ");
    // PR #92 review: JSON in any spelling stays JSON, help gets no note
    for (const args of [
      ["guide", "--json"],
      ["guide", "--json=true"],
      ["--json", "guide"],
    ]) {
      const j = await call({ args });
      expect(() => JSON.parse(j.text), args.join(" ")).not.toThrow();
      expect(j.text).not.toMatch(/use your own tools for reading/);
    }
    expect((await call({ args: ["guide", "--help"] })).text).not.toContain(
      GUIDE_HERE.trim(),
    );
  });
  // the CLI reads "--help false" as help off, so such a call would run the command
  it("runs nothing but help without a campaign, however help is turned back off", async () => {
    const target = join(home, "not-asked-for");
    for (const off of [
      ["--help", "false"],
      ["--help=false"],
      ["--help", "--json", "false"],
      ["--help=false", "--help"],
      ["--name", "--help"],
      ["--", "--help"],
    ]) {
      const r = await call({ args: ["init", target, ...off] });
      expect(r.isError, `${off.join(" ")}: ${r.text}`).toBe(true);
      expect(existsSync(target), off.join(" ")).toBe(false);
    }
    for (const args of [
      ["--help"],
      ["init", "--help"],
      ["roll", "-h", "--json"],
    ])
      expect((await call({ args })).isError, args.join(" ")).toBe(false);
  });
  it("answers a named folder with no campaign itself, never with the CLI's --campaign hint", async () => {
    const r = await call({ campaign: "nowhere-yet", args: ["scene"] });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('No campaign is in the folder "nowhere-yet"');
    expect(r.text).not.toContain("--campaign");
  });
  it(
    "stops a command that ignores SIGTERM, and cuts output well under a client's 10 MB",
    async () => {
      const own = mkdtempSync(join(tmpdir(), "bardo-mcp-fake-"));
      const fake = join(own, "fake-cli.mjs");
      writeFileSync(
        fake,
        `process.on("SIGTERM", () => {});
if (process.argv[2] === "loud") process.stdout.write("x".repeat(${2 * MAX_OUTPUT}));
setInterval(() => undefined, 1000);
`,
      );
      const started = Date.now();
      const slow = await run(["quiet"], own, fake, 300);
      expect(Date.now() - started).toBeLessThan(
        budget(300 + KILL_AFTER_MS + 3000),
      );
      expect(slow.code).toBe(1);
      expect(slow.stderr).toContain("The server stopped this bardo command");
      // longer than the hang above: node must start and print before it is stopped
      const loud = await run(["loud"], own, fake, 3_000);
      expect(loud.stdout.length).toBeLessThanOrEqual(MAX_OUTPUT);
      expect(loud.stderr).toContain("only its start is shown");
      // a read that printed too much is not asked to run history, which would print as much
      expect(loud.stderr).toContain("Ask for less");
      expect(MAX_OUTPUT).toBeLessThan(10 * 1024 * 1024);
      expect(TIMEOUT_MS).toBeLessThan(60_000);
      rmSync(own, { recursive: true, force: true });
    },
    20_000 * SLOW,
  );
  it("has two tools: campaigns, and bardo for one command", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["bardo", "campaigns"]);
  });
  it("makes a campaign in the campaigns folder, lists it, and plays it", async () => {
    const none = await client.callTool({ name: "campaigns", arguments: {} });
    expect(JSON.stringify(none)).toContain("No campaigns yet");
    const made = await call({
      campaign: "ash-road",
      args: ["init", "--name", "Ash Road"],
    });
    expect(made.isError, made.text).toBe(false);
    expect(existsSync(join(root, "ash-road", "bardo.json"))).toBe(true);
    const list = await client.callTool({ name: "campaigns", arguments: {} });
    expect(JSON.stringify(list)).toContain("`ash-road`: Ash Road");
    const guide = await call({ campaign: "ash-road", args: ["guide"] });
    expect(guide.isError).toBe(false);
    expect(guide.text).toContain("# Game Master guide: Ash Road");
    // a refusal comes back as an error, with Bardo's own words
    const refused = await call({
      campaign: "ash-road",
      args: ["roll", "2d6", "--who", "nobody"],
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).not.toBe("");
  });
  it("runs only the guide and help without a campaign", async () => {
    const topic = await call({ args: ["guide", "rolls"] });
    expect(topic.isError, topic.text).toBe(false);
    expect(topic.text).toContain("# bardo guide rolls");
    expect((await call({ args: ["scene"] })).isError).toBe(true);
  });
  it("never reaches outside the campaigns folder", async () => {
    for (const campaign of ["../out", "a/b", "/tmp/x", "..", "CON", "x "]) {
      const r = await call({ campaign, args: ["init", "--name", "X"] });
      expect(r.isError, campaign).toBe(true);
    }
    for (const args of [
      ["scene", "--campaign", home],
      ["scene", `--campaign=${home}`],
    ]) {
      const r = await call({ campaign: "ash-road", args });
      expect(r.isError, args.join(" ")).toBe(true);
      expect(r.text).toMatch(/Leave out --campaign/);
    }
    // init takes the folder the server gives it, whatever words come with it (issue #70)
    for (const args of [
      ["--json", "init", join(home, "escape"), "--name", "E"],
      ["init", join(home, "escape"), "--name", "E"],
      ["init", "../escape", "--name", "E"],
      ["init", "--here", "--name", "E"],
      ["--log-level", "none", "init", "../../escape"],
      ["--version", "init", "x"],
    ]) {
      const r = await call({ campaign: "r", args });
      expect(r.isError, args.join(" ")).toBe(true);
    }
    expect(readdirSync(home)).toEqual(["campaigns"]);
    expect(readdirSync(root)).toEqual(["ash-road"]);
  });
  it("takes --json before the command, as the CLI does", async () => {
    const r = await call({ campaign: "ash-road", args: ["--json", "scene"] });
    expect(r.isError, r.text).toBe(false);
    expect(JSON.parse(r.text)).toMatchObject({ ok: true, command: "scene" });
  });
  it("runs help and the version alone without a campaign, and refuses --write", async () => {
    for (const args of [["-h"], ["-v"], ["--json", "--version"]])
      expect((await call({ args })).isError, args.join(" ")).toBe(false);
    for (const args of [
      ["guide", "--write"],
      ["guide", "--write=true"],
      ["guide", "--write=yes", "--force"],
    ]) {
      const w = await call({ args });
      expect(w.isError, args.join(" ")).toBe(true);
      expect(w.text).toMatch(/--write writes into a campaign/);
    }
  });
  // #72: an answer that asks for a hand edit says what the model can do instead here
  it("adds what to do to a refusal that asks for a hand edit, which the model cannot make here", async () => {
    const made = await call({
      campaign: "torn",
      args: ["init", "--name", "T"],
    });
    expect(made.isError, made.text).toBe(false);
    // the broken secret line keeps the file on the refusal path: what it hides is not known
    writeFileSync(
      join(root, "torn", "npcs", "mara.md"),
      "---\nbardo: npc\nid: mara\nname: [\nsecret:\n  token: [x\n---\n",
    );
    const r = await call({ campaign: "torn", args: ["scene"] });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Fix it by hand");
    expect(r.text.endsWith(HAND_EDIT_HERE)).toBe(true);
    expect(HAND_EDIT_HERE).toMatch(/ask the player/);
    // JSON stays JSON; a refusal that asks for no hand edit gets no note
    const j = await call({ campaign: "torn", args: ["--json", "scene"] });
    expect(JSON.parse(j.text)).toMatchObject({ error: { code: "BAD_FILE" } });
    const other = await call({ campaign: "ash-road", args: ["show", "x"] });
    expect(other.isError).toBe(true);
    expect(other.text).not.toContain(HAND_EDIT_HERE.trim());
    // a hand edit in other words, and a command that is none (PR #100 review)
    const table = [
      "table",
      "add",
      "omens",
      "--name",
      "Omens",
      "--entry",
      "Crow",
      "--entry",
      "Hare",
    ];
    expect((await call({ campaign: "ash-road", args: table })).isError).toBe(
      false,
    );
    const again = await call({ campaign: "ash-road", args: table });
    expect(again.text).toContain("TABLE_EXISTS");
    expect(again.text.endsWith(HAND_EDIT_HERE)).toBe(true);
    const create = await call({
      campaign: "ash-road",
      args: ["create", "x", "X"],
    });
    expect(create.text).toContain("NO_CREATION_RULE");
    expect(create.text).not.toContain(HAND_EDIT_HERE.trim());
    // check's own CHECK_FAILED line names --accept's hand edits and asks for none: a torn log
    // line is one bardo check --fix repairs (PR #107 review)
    rmSync(join(root, "torn"), { recursive: true, force: true });
    expect(
      (await call({ campaign: "torn", args: ["init", "--name", "T"] })).isError,
    ).toBe(false);
    appendFileSync(join(root, "torn", ".bardo", "events.jsonl"), '{"seq":');
    const failed = await call({ campaign: "torn", args: ["check"] });
    expect(failed.isError).toBe(true);
    expect(failed.text).toContain("CHECK_FAILED");
    expect(failed.text).toContain("bardo check --fix");
    expect(failed.text).not.toContain(HAND_EDIT_HERE.trim());
    rmSync(join(root, "torn"), { recursive: true, force: true });
  });
  // #240: a game master with no file tool sets each rule file up with bardo rules put
  it("lets a game master set up each rule file through rules put, with no file edit, and waits for the player's approval", async () => {
    const name = "rules-put";
    const made = await call({ campaign: name, args: ["init", "--name", "R"] });
    expect(made.isError, made.text).toBe(false);
    for (const m of ["calendar", "downtime", "exploration"])
      expect(
        (await call({ campaign: name, args: ["module", "on", m] })).isError,
      ).toBe(false);
    const texts: [string, string, string][] = [
      [
        "advancement",
        "advancement",
        "---\nbardo: advancement\nid: advancement\nlevels:\n  - 2 at 10: counter hp +2\n---\nGrowth.\n",
      ],
      [
        "creation",
        "making",
        "---\nbardo: creation\nid: making\nstats:\n  - grit: 2d6\n---\nMaking.\n",
      ],
      [
        "activity",
        "training",
        "---\nbardo: activity\nid: training\ncheck: notice\nevery: week\nresults:\n  - success: self skill +1\n---\nTraining.\n",
      ],
      [
        "supplies",
        "supplies",
        "---\nbardo: supplies\nid: supplies\nstock: packs\nspend:\n  - rations: 1\n---\nRations.\n",
      ],
      [
        "calendar",
        "calendar",
        "# Calendar\n<!-- bardo:calendar v1 -->\nhours per day: 24\nstart: 1 | 1 | 1\nleap: none\n\n## Months\n- Thaw | 30\n\n## Weekdays\n- Moonday\n",
      ],
    ];
    for (const [kind, id, text] of texts) {
      const put = await call({
        campaign: name,
        args: ["rules", "put", kind, `--text=${text}`],
      });
      expect(put.isError, put.text).toBe(false);
      expect(put.text).not.toContain(HAND_EDIT_HERE.trim());
      expect(
        readdirSync(join(root, name, "rules")).length,
        kind,
      ).toBeGreaterThan(0);
      const approved = await call({
        campaign: name,
        args: ["rules", "approve", id],
      });
      expect(approved.isError, approved.text).toBe(false);
    }
    expect(
      readFileSync(join(root, name, "rules/world/calendar.md"), "utf8"),
    ).toContain("status: approved");
    const bad = await call({
      campaign: name,
      args: ["rules", "put", "supplies", "--text=---\nbardo: supplies\n---\n"],
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("BAD_RULE");
    expect((await call({ campaign: name, args: ["check"] })).isError).toBe(
      false,
    );
    expect(GUIDE_HERE).not.toContain("calendar.md");
    expect(GUIDE_HERE).toContain("bardo rules put");
  });
  it("runs bardo vet with the inline --text= form: a hidden name is flagged, a shown-as passes (#168)", async () => {
    const name = "vet-168";
    expect(
      (await call({ campaign: name, args: ["init", "--name", "V"] })).isError,
    ).toBe(false);
    const added = await call({
      campaign: name,
      args: ["add", "npc", "Sister Ide", "--shown-as", "a hooded pilgrim"],
    });
    expect(added.isError, added.text).toBe(false);
    const vet = (text: string) =>
      call({ campaign: name, args: ["vet", "--gm", `--text=${text}`] });
    const leak = await vet('Sister Ide, "quote" and a --flag, nods.');
    expect(leak.isError).toBe(true);
    expect(leak.text).toContain("NARRATION_LEAK");
    expect(leak.text).toContain("HIDDEN_NAME");
    expect(leak.text).toContain("a hooded pilgrim");
    const clean = await vet("A hooded pilgrim nods.");
    expect(clean.isError, clean.text).toBe(false);
    expect(clean.text).toContain("Clean");
    const party = await call({
      campaign: name,
      args: ["vet", "--text=Sister Ide nods."],
    });
    expect(party.isError).toBe(true);
    expect(party.text).not.toContain("Ide");
  });
  // #72: parallel calls on one campaign raced, and all but one got STALE
  it(
    "runs parallel calls on one campaign in turn, so each one is recorded",
    async () => {
      const added = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          call({
            campaign: "ash-road",
            args: ["add", "npc", `Twin ${i}`, "--text", "A twin."],
          }),
        ),
      );
      for (const r of added) expect(r.isError, r.text).toBe(false);
      expect(readdirSync(join(root, "ash-road", "npcs"))).toEqual(
        expect.arrayContaining(
          Array.from({ length: 6 }, (_, i) => `twin-${i}.md`),
        ),
      );
    },
    60_000 * SLOW,
  );
  it("runs calls on one campaign in turn and on two campaigns at once", async () => {
    const started: string[] = [];
    let open = () => {};
    const gate = new Promise<void>((r) => {
      open = r;
    });
    const job = (name: string) => async () => {
      started.push(name);
      await gate;
      return name;
    };
    const first = inTurn("turns-a", job("a1"));
    const second = inTurn("turns-a", job("a2"));
    const other = inTurn("turns-b", job("b1"));
    await new Promise((r) => setTimeout(r, 50));
    expect(started).toEqual(["a1", "b1"]);
    open();
    expect(await Promise.all([first, second, other])).toEqual([
      "a1",
      "a2",
      "b1",
    ]);
    expect(started).toEqual(["a1", "b1", "a2"]);
    // a job that fails does not hold up the next one
    await expect(
      inTurn("turns-a", () => Promise.reject(new Error("x"))),
    ).rejects.toThrow("x");
    expect(await inTurn("turns-a", async () => "after")).toBe("after");
  });
  // PR #100 review: a call that waits its turn past the client's patience must never run late,
  // unseen, where a retry would record it twice
  it("never runs a queued call the client gave up on or that waited its time away", async () => {
    const [mine, theirs] = InMemoryTransport.createLinkedPair();
    await bardoServer(root, "0").connect(theirs);
    const local = new Client({ name: "test", version: "0" });
    await local.connect(mine);
    const add = (name: string, timeout?: number) =>
      local.callTool(
        {
          name: "bardo",
          arguments: { campaign: "ash-road", args: ["add", "npc", name] },
        },
        undefined,
        timeout === undefined ? {} : { timeout },
      );
    // a link to the folder waits in the same line
    symlinkSync(join(root, "ash-road"), join(root, "ash-link"), "junction");
    const hold = () => {
      let open = () => {};
      const held = inTurn(
        realpathSync(join(root, "ash-road")).toLowerCase(),
        () =>
          new Promise<void>((r) => {
            open = r;
          }),
      );
      return async () => {
        open();
        await held;
      };
    };
    try {
      let release = hold();
      let seen = false;
      const linked = local
        .callTool({
          name: "bardo",
          arguments: { campaign: "ash-link", args: ["scene"] },
        })
        .finally(() => {
          seen = true;
        }) as Promise<{ isError?: boolean }>;
      await expect(add("Late", 300)).rejects.toThrow(/timed out/i);
      expect(seen).toBe(false);
      await release();
      // the linked call waited behind the cancelled one, whose turn has now come and gone
      expect((await linked).isError).not.toBe(true);
      const npcs = join(root, "ash-road", "npcs");
      expect(existsSync(join(npcs, "late.md"))).toBe(false);
      release = hold();
      const slow = add("Slow") as Promise<{
        isError?: boolean;
        content: { text: string }[];
      }>;
      await new Promise((r) => setTimeout(r, 100));
      const now = Date.now();
      // 3 s left: too little to start a command that must not be cut short
      const later = vi
        .spyOn(Date, "now")
        .mockReturnValue(now + TIMEOUT_MS - 3_000);
      const late = await release()
        .then(() => slow)
        .finally(() => later.mockRestore());
      expect(late.isError).toBe(true);
      expect(late.content[0]?.text).toMatch(/did not run/);
      expect(existsSync(join(npcs, "slow.md"))).toBe(false);
    } finally {
      await local.close();
      rmSync(join(root, "ash-link"), { recursive: true, force: true });
    }
  });
  it("refuses play, which would wait for typed lines no call can give", async () => {
    await call({ campaign: "ash-road", args: ["init", "--name", "Ash Road"] });
    const r = await call({
      campaign: "ash-road",
      args: ["play", "--agent", "claude"],
    });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("bardo play does not work through this server");
    expect((await call({ args: ["play", "--help"] })).isError).toBe(false);
  });
  it("reads a relative --recap-file from the campaign folder", async () => {
    cpSync(
      fileURLToPath(
        new URL("../../../examples/the-salt-road", import.meta.url),
      ),
      join(root, "recaps"),
      { recursive: true },
    );
    writeFileSync(join(root, "recaps", "r.txt"), "A quiet night.");
    await call({ campaign: "recaps", args: ["setup", "done"] });
    await call({ campaign: "recaps", args: ["session", "start"] });
    const r = await call({
      campaign: "recaps",
      args: ["session", "end", "--recap-file", "r.txt"],
    });
    expect(r.isError, r.text).toBe(false);
  });
  it("answers words a process cannot be given in Bardo's words, not Node's", async () => {
    await call({ campaign: "words", args: ["init", "--name", "Words"] });
    for (const args of [
      ["record", "a" + String.fromCharCode(0) + "b"],
      ["record", ...Array.from({ length: 198 }, () => "y".repeat(16_000))],
    ]) {
      const r = await call({ campaign: "words", args });
      expect(r.isError).toBe(true);
      expect(r.text).toMatch(/too long|null byte/);
      expect(r.text).not.toMatch(/spawn|E2BIG|argument 'args/);
      const j = await call({ campaign: "words", args: [...args, "--json"] });
      expect(JSON.parse(j.text)).toMatchObject({ ok: false });
    }
  });
  // #72: a campaign name is the player's words, never Markdown in the list
  it("lists a campaign name with Markdown in it as plain text", async () => {
    const made = await call({
      campaign: "ticks",
      args: ["init", "--name", "Tick `x` *bold* [l](u)"],
    });
    expect(made.isError, made.text).toBe(false);
    const list = (await client.callTool({
      name: "campaigns",
      arguments: {},
    })) as { content: { text: string }[] };
    expect(list.content[0]?.text).toContain(
      "- `ticks`: Tick \\`x\\` \\*bold\\* \\[l\\](u)",
    );
    rmSync(join(root, "ticks"), { recursive: true, force: true });
  });
  // #72: a call that asked for JSON gets the server's own refusals in the CLI's shape
  it("refuses in JSON when the call asked for JSON", async () => {
    for (const [campaign, args, code] of [
      ["ash-road", ["--json", "scene", "--campaign", home], "USAGE"],
      ["ash-road", ["--json", "--log-level", "x", "scene"], "USAGE"],
      [undefined, ["scene", "--json"], "USAGE"],
      ["../out", ["scene", "--json=true"], "USAGE"],
      ["r", ["init", "--json", "--here"], "USAGE"],
      ["nowhere-yet", ["scene", "--json"], "NO_CAMPAIGN"],
    ] as const) {
      const r = await call({
        ...(campaign === undefined ? {} : { campaign }),
        args: [...args],
      });
      expect(r.isError, args.join(" ")).toBe(true);
      const j = JSON.parse(r.text);
      expect(j, args.join(" ")).toMatchObject({
        ok: false,
        error: { code, message: expect.any(String) },
      });
      expect(Object.keys(j.error).sort()).toEqual(["code", "hint", "message"]);
    }
    // without --json, the same refusal is text
    const t = await call({ campaign: "nowhere-yet", args: ["scene"] });
    expect(t.text).toMatch(/^No campaign is in the folder/);
  });
  it("will not run without a campaign when one lies above its temporary folder", async () => {
    // a shared /tmp another user can write to, or a TMPDIR inside a campaign (PR #79 review)
    const planted = mkdtempSync(join(tmpdir(), "bardo-mcp-planted-"));
    writeFileSync(join(planted, "bardo.json"), '{"bardo":2,"name":"Planted"}');
    const tmp = join(planted, "tmp");
    mkdirSync(tmp);
    const mine = new Client({ name: "test", version: "0" });
    try {
      await mine.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [BIN],
          env: {
            ...(process.env as Record<string, string>),
            BARDO_CAMPAIGNS: root,
            TMPDIR: tmp,
            TEMP: tmp,
            TMP: tmp,
          },
          stderr: "pipe",
        }),
      );
      const guide = (await mine.callTool({
        name: "bardo",
        arguments: { args: ["guide"] },
      })) as { isError?: boolean; content: { text: string }[] };
      expect(guide.isError).toBe(true);
      expect(guide.content[0]?.text).toMatch(/A campaign lies above/);
      expect(guide.content[0]?.text).not.toContain("Planted");
      expect(existsSync(join(planted, "AGENTS.md"))).toBe(false);
    } finally {
      await mine.close();
      rmSync(planted, { recursive: true, force: true });
    }
  });
  it("a call with no campaign finds no campaign above the campaigns folder, and writes nothing", async () => {
    const outer = mkdtempSync(join(tmpdir(), "bardo-mcp-outer-"));
    const mine = new Client({ name: "test", version: "0" });
    try {
      await mine.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [BIN],
          env: {
            ...(process.env as Record<string, string>),
            BARDO_CAMPAIGNS: join(outer, "campaigns"),
          },
          stderr: "pipe",
        }),
      );
      const made = (await mine.callTool({
        name: "bardo",
        arguments: { campaign: "inner", args: ["init", "--name", "Inner"] },
      })) as { isError?: boolean };
      expect(made.isError).not.toBe(true);
      // make the folder around the campaigns folder a campaign, named Inner
      writeFileSync(
        join(outer, "bardo.json"),
        readFileSync(join(outer, "campaigns", "inner", "bardo.json")),
      );
      const guide = (await mine.callTool({
        name: "bardo",
        arguments: { args: ["guide"] },
      })) as {
        content: { text: string }[];
      };
      expect(guide.content[0]?.text).not.toContain("Inner");
      const write = (await mine.callTool({
        name: "bardo",
        arguments: { args: ["guide", "--write"] },
      })) as { isError?: boolean };
      expect(write.isError).toBe(true);
      expect(existsSync(join(outer, "AGENTS.md"))).toBe(false);
    } finally {
      await mine.close();
      rmSync(outer, { recursive: true, force: true });
    }
  });
  it("a campaign's folder is always a direct child of the campaigns folder (property)", () => {
    const base = join(home, "root");
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (name) => {
        const dir = campaignDir(base, name);
        if (dir !== null) {
          expect(dirname(dir)).toBe(base);
          expect(dir.slice(base.length + 1)).toBe(name);
        }
      }),
      { numRuns: 2000 },
    );
    mkdirSync(base, { recursive: true });
  });
});
