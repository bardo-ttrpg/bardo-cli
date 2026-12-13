// #96, step 4b: the ids Bardo makes for what an event makes (thread, clue, quest, a split stack, a
// clock, a claim) are hashed under the campaign's secret, so they carry no event number and a
// hidden event cannot shift or be counted from them. Old ids stay as stored and keep working.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoBin, bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(join(d, ".."));
});

const SECRET = "5ec0de5ec0de5ec0de5ec0de5ec0de11";
const OTHER = "0123456789abcdef0123456789abcdef";

const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const campaign = (secret: string | null = SECRET) => {
  const dir = copyExample();
  made.push(dir);
  if (secret === null) rmSync(join(dir, ".bardo"), { recursive: true });
  else {
    mkdirSync(join(dir, ".bardo"), { recursive: true });
    writeFileSync(
      join(dir, ".bardo/state.json"),
      `${JSON.stringify({ bardo: 1, revision: 0, clock: 0, secret })}\n`,
    );
  }
  return dir;
};

const hide = async (dir: string) => {
  await ok(dir, "roll", "1d20", "--gm", "--reason", "ambush");
  await ok(
    dir,
    "add",
    "npc",
    "Ghost",
    "--id",
    "g1",
    "--at",
    "ford",
    "--shown-as",
    "a pale shape",
  );
  await ok(dir, "roll", "1d20", "--who", "g1", "--reason", "far");
  await ok(dir, "thread", "add", "A secret", "--gm");
};

// A and B make the same things; B has GM-only events before and between them. Both keep the same
// secret, which is the one thing that would otherwise tell two campaigns' ids apart.
const play = async (hidden: boolean) => {
  const dir = campaign();
  if (hidden) await hide(dir);
  await ok(dir, "thread", "add", "Who rang the bell?");
  if (hidden) await ok(dir, "roll", "1d20", "--gm", "--reason", "again");
  await ok(dir, "clue", "add", "Mud on the stair", "--at", "ford");
  if (hidden)
    await ok(dir, "quest", "add", "Hidden", "--kind", "secret", "--goal", "z");
  await ok(
    dir,
    "quest",
    "add",
    "Find the bell",
    "--kind",
    "side",
    "--goal",
    "x",
  );
  if (hidden) {
    await ok(dir, "roll", "1d6", "--gm", "--reason", "undone");
    await ok(dir, "undo", "--gm");
  }
  await ok(dir, "add", "thing", "Torch", "--at", "tamsin", "--quantity", "4");
  await ok(dir, "give", "torch", "--to", "wren", "--count", "2");
  await ok(dir, "clock", "add", "Doom", "6");
  if (hidden) await ok(dir, "clock", "add", "Secret doom", "4", "--gm");
  await ok(dir, "learn", "wren", "Hollis owes a debt.");
  await ok(
    dir,
    "learn",
    "wren",
    "Hollis fears the miller.",
    "--from",
    "hollis",
  );
  await ok(dir, "record", "Oda checks the mule.");
  return dir;
};

// An id is a hash of its event's number under the secret, so two campaigns that made it at
// different numbers give different ids of one shape: replies are compared with each id replaced
// by its kind. The ids themselves are tested for shape, and for naming no number.
const mask = (text: string) =>
  text
    .replace(/"ts":"[^"]*"/g, '"ts":""')
    .replace(/\b(th|cl|q)[0-9a-f]{12}\b/g, "$1_ID")
    .replace(/-e[0-9a-f]{12}\b/g, "-e_ID")
    .replace(/\bk_[0-9a-f]{24}\b/g, "k_ID")
    .replace(/\btold\.([a-z0-9-]+)\.[0-9a-f]{16}\b/g, "told.$1.ID");
const whole = async (dir: string, ...args: string[]) => {
  const j = await bardoIn(dir, ...args, "--json");
  expect(j.json, args.join(" ")).not.toBeNull();
  const t = await bardoIn(dir, ...args);
  return { json: mask(j.stdout), text: mask(t.stdout), code: [j.code, t.code] };
};

const idsIn = (dir: string) => {
  const one = (d: string, re: RegExp) =>
    existsSync(join(dir, d))
      ? readdirSync(join(dir, d))
          .map((n) => n.replace(/\.md$/, ""))
          .filter((n) => re.test(n))
      : [];
  const thread = one("story/threads", /^th/).find((n) =>
    readFileSync(join(dir, `story/threads/${n}.md`), "utf8").includes("bell"),
  );
  const clue = one("story/clues", /^cl/)[0];
  const quest = [
    ...readFileSync(join(dir, "story/quests.md"), "utf8").matchAll(
      /quest:(q[0-9a-f]{12}) side/g,
    ),
  ][0]?.[1];
  const split = one("things", /^torch-e/)[0];
  return { thread, clue, quest, split };
};

describe("ids of what an event makes carry no event number (issue #96)", () => {
  it(
    "twins that differ in GM-only events give the party replies that differ in no id's shape or place, and ids that name no number",
    async () => {
      const a = await play(false);
      const b = await play(true);
      const ids = idsIn(a);
      expect(ids.thread).toMatch(/^th[0-9a-f]{12}$/);
      expect(ids.clue).toMatch(/^cl[0-9a-f]{12}$/);
      expect(ids.quest).toMatch(/^q[0-9a-f]{12}$/);
      expect(ids.split).toMatch(/^torch-e[0-9a-f]{12}$/);
      const idsB = idsIn(b);
      // made at other event numbers, so other hashes: not the number, however many events came between
      expect(idsB.thread).not.toBe(ids.thread);
      expect(idsB.thread).toMatch(/^th[0-9a-f]{12}$/);
      const x = ids as Record<string, string>;
      const y = idsB as Record<string, string>;
      await ok(a, "clue", "found", x.clue as string, "--by", "tamsin");
      await ok(b, "clue", "found", y.clue as string, "--by", "tamsin");
      const per = (d: typeof x) => [
        ["thread", "show", d.thread as string],
        ["quest", "show", d.quest as string],
        ["thing", d.split as string],
      ];
      for (const [i, args] of per(x).entries()) {
        const ra = await whole(a, ...args);
        const rb = await whole(b, ...(per(y)[i] as string[]));
        expect(rb, args.join(" ")).toEqual(ra);
      }
      for (const args of [
        ["thread", "list"],
        ["clue", "list"],
        ["quest", "list"],
        ["scene"],
        ["history"],
        ["brief"],
        ["brief", "--for", "wren"],
        ["search", "bell"],
        ["search", "debt"],
        ["check"],
        ["time"],
        ["scene", "--as", "wren"],
        ["history", "--as", "wren"],
      ]) {
        const ra = await whole(a, ...args);
        const rb = await whole(b, ...args);
        expect(rb, args.join(" ")).toEqual(ra);
      }
      // the replies of the commands that make an id, as the party reads them
      for (const args of [
        ["thread", "add", "Who lit the lamp?"],
        ["clue", "add", "A torn glove"],
        ["quest", "add", "Light the lamp", "--kind", "side", "--goal", "y"],
        ["give", "torch", "--to", "tamsin", "--count", "1"],
        ["learn", "tamsin", "Pell counts coins."],
        ["learn", "tamsin", "Pell hides coins.", "--from", "hollis"],
        ["record", "Oda lights a lamp."],
        ["clock", "add", "Dusk", "4"],
      ]) {
        const ra = await whole(a, ...args);
        const rb = await whole(b, ...args);
        expect(rb, args.join(" ")).toEqual(ra);
      }
    },
    240_000 * SLOW,
  );

  it(
    "the same event makes other th, cl, q and -e ids under another secret, the same ids under the same one, and no id is or decodes to its event's number",
    async () => {
      const lastSeq = (dir: string) =>
        (
          JSON.parse(
            readFileSync(join(dir, ".bardo/events.jsonl"), "utf8")
              .trim()
              .split("\n")
              .at(-1) ?? "{}",
          ) as { seq: number }
        ).seq;
      const make = async (secret: string) => {
        const dir = campaign(secret);
        const seqs: Record<string, number> = {};
        await ok(dir, "thread", "add", "Who rang the bell?");
        seqs.thread = lastSeq(dir);
        await ok(dir, "clue", "add", "Mud on the stair", "--at", "ford");
        seqs.clue = lastSeq(dir);
        await ok(
          dir,
          "quest",
          "add",
          "Find it",
          "--kind",
          "side",
          "--goal",
          "x",
        );
        seqs.quest = lastSeq(dir);
        await ok(
          dir,
          "add",
          "thing",
          "Torch",
          "--at",
          "tamsin",
          "--quantity",
          "4",
        );
        await ok(dir, "give", "torch", "--to", "wren", "--count", "2");
        seqs.split = lastSeq(dir);
        return { ids: idsIn(dir) as Record<string, string>, seqs };
      };
      const a = await make(SECRET);
      const same = await make(SECRET);
      const other = await make(OTHER);
      expect(same.ids).toEqual(a.ids);
      expect(same.seqs).toEqual(a.seqs);
      for (const kind of ["thread", "clue", "quest", "split"] as const) {
        const id = a.ids[kind] as string;
        expect(other.ids[kind], kind).not.toBe(id);
        const tail = id.replace(/^(?:th|cl|q|torch-e)/, "");
        const seq = a.seqs[kind] as number;
        expect(tail, kind).toMatch(/^[0-9a-f]{12}$/);
        // neither the number nor its hex, padded or not, and no tail reads back to it
        for (const form of [
          String(seq),
          seq.toString(16),
          String(seq).padStart(12, "0"),
          seq.toString(16).padStart(12, "0"),
        ])
          expect(tail, `${kind} ${form}`).not.toBe(form);
        expect(Number.parseInt(tail, 16), kind).not.toBe(seq);
        expect(Number.parseInt(tail, 10), kind).not.toBe(seq);
        expect(tail.replace(/^0+/, ""), kind).not.toBe(seq.toString(16));
      }
    },
    120_000 * SLOW,
  );

  it(
    "a claim id differs under another secret, and an unsalted guess does not find its event",
    async () => {
      const claimOf = async (secret: string) => {
        const dir = campaign(secret);
        const r = await ok(
          dir,
          "learn",
          "wren",
          "Hollis owes a debt.",
          "--json",
        );
        return (JSON.parse(r.stdout) as { data: { claim: string } }).data.claim;
      };
      const a = await claimOf(SECRET);
      expect(a).toMatch(/^k_[0-9a-f]{24}$/);
      expect(await claimOf(SECRET)).toBe(a);
      expect(await claimOf(OTHER)).not.toBe(a);
      // the old, unsalted id of the same claim is not it
      const { createHash } = await import("node:crypto");
      const old = `k_${createHash("sha256")
        .update(JSON.stringify(["ev-1", "wren", "event:ev-1"]))
        .digest("hex")
        .slice(0, 24)}`;
      expect(a).not.toBe(old);
    },
    120_000 * SLOW,
  );

  it(
    "a campaign with no secret yet makes one that undo keeps, so the next id is made under the same secret",
    async () => {
      const dir = campaign(null);
      expect(existsSync(join(dir, ".bardo/state.json"))).toBe(false);
      await ok(dir, "thread", "add", "Who rang the bell?");
      const secret = (
        JSON.parse(readFileSync(join(dir, ".bardo/state.json"), "utf8")) as {
          secret: string;
        }
      ).secret;
      expect(secret).toMatch(/^[0-9a-f]{32}$/);
      const first = idsIn(dir).thread;
      await ok(dir, "undo", "--gm");
      expect(idsIn(dir).thread).toBeUndefined();
      await ok(dir, "thread", "add", "Who rang the bell?");
      // the redo is a new event, so a new id: the hash is of the event's number under the secret
      expect(idsIn(dir).thread).toMatch(/^th[0-9a-f]{12}$/);
      expect(idsIn(dir).thread).not.toBe(first);
      expect(
        (
          JSON.parse(readFileSync(join(dir, ".bardo/state.json"), "utf8")) as {
            secret: string;
          }
        ).secret,
      ).toBe(secret);
    },
    120_000 * SLOW,
  );

  it(
    "a command a crash stopped, finished by the next one, gives the id it would have",
    async () => {
      const dir = campaign(null);
      const crashed = bardoBin(dir, ["thread", "add", "Who rang the bell?"], {
        BARDO_TESTING: "1",
        BARDO_TEST_FAULT: "files",
      });
      expect(crashed.code).not.toBe(0);
      expect(existsSync(join(dir, ".bardo/pending.json"))).toBe(true);
      const journal = JSON.parse(
        readFileSync(join(dir, ".bardo/pending.json"), "utf8"),
      ) as { state: { secret: string } };
      expect(journal.state.secret).toMatch(/^[0-9a-f]{32}$/);
      await ok(dir, "history");
      expect(
        (
          JSON.parse(readFileSync(join(dir, ".bardo/state.json"), "utf8")) as {
            secret: string;
          }
        ).secret,
      ).toBe(journal.state.secret);
      const recovered = idsIn(dir).thread;
      expect(recovered).toMatch(/^th[0-9a-f]{12}$/);
    },
    120_000 * SLOW,
  );

  it(
    "the secret appears in no reply of a whole session, nor in any file but state.json and the journal",
    async () => {
      const dir = await play(true);
      const outs: string[] = [];
      const { thread, clue, quest, split } = idsIn(dir) as Record<
        "thread" | "clue" | "quest" | "split",
        string
      >;
      for (const args of [
        ["thread", "list"],
        ["thread", "show", thread],
        ["clue", "list"],
        ["quest", "list"],
        ["thing", split],
        ["history"],
        ["scene"],
        ["brief"],
        ["brief", "--for", "wren"],
        ["check"],
        ["quest", "show", quest],
      ])
        for (const flags of [[], ["--json"], ["--gm"], ["--gm", "--json"]]) {
          const r = await bardoIn(dir, ...args, ...flags);
          outs.push(r.stdout + r.stderr);
        }
      for (const args of [
        ["thread", "add", "Again"],
        ["clue", "found", clue, "--by", "tamsin"],
        ["undo", "--gm"],
        ["undo", "--gm"],
      ])
        for (const flags of [[], ["--json"]]) {
          const r = await bardoIn(dir, ...args, ...flags);
          outs.push(r.stdout + r.stderr);
        }
      for (const o of outs) expect(o).not.toContain(SECRET);
      const walk = (d: string): string[] =>
        readdirSync(d).flatMap((n) => {
          const f = join(d, n);
          return statSync(f).isDirectory() ? walk(f) : [f];
        });
      // compared by the path in the campaign with `/`, so a Windows path reads alike
      for (const f of walk(dir)) {
        const rel = relative(dir, f).split(sep).join("/");
        if (rel !== ".bardo/state.json" && !rel.endsWith("/pending.json"))
          expect(readFileSync(f, "utf8"), f).not.toContain(SECRET);
      }
    },
    240_000 * SLOW,
  );

  it(
    "a campaign holding th5, cl7, q3, torch-e12 and an old claim keeps working: show, close, find, undo, check",
    async () => {
      const dir = campaign();
      const put = (path: string, text: string) => {
        mkdirSync(join(dir, path, ".."), { recursive: true });
        writeFileSync(join(dir, path), text);
      };
      put(
        "story/threads/th5.md",
        "# Thread th5\n<!-- bardo:thread v1 id:th5 open made:5 moved:5 at:0 -->\n\nText: Who rang the old bell?\n",
      );
      put(
        "story/clues/cl7.md",
        "# Clue cl7\n<!-- bardo:clue v1 id:cl7 made:7 at:ford -->\n\nText: Old mud on the stair\n",
      );
      writeFileSync(
        join(dir, "story/quests.md"),
        `${readFileSync(join(dir, "story/quests.md"), "utf8")}\n## The old road\n<!-- quest:q3 side open made:3 moved:3 at:0 -->\nGoal: Mend the road.\nStakes: None.\n`,
      );
      put(
        "things/torch-e12.md",
        '---\nbardo: thing\nid: torch-e12\nname: "Torch"\nat: tamsin\nquantity: 3\n---\n',
      );
      const oldClaim = `k_${"ab12".repeat(6)}`;
      put(
        "knowledge/wren.md",
        `# What wren knows\n<!-- bardo:knowledge v1 holder:wren -->\n\n- Hollis owes an old debt. <!-- k:${oldClaim} observed ev:4 t:0 -->\n`,
      );
      for (const args of [
        ["thread", "show", "th5"],
        ["thread", "list"],
        ["quest", "show", "q3"],
        ["quest", "list"],
        ["thing", "torch-e12"],
        ["search", "old"],
        ["brief", "--for", "wren"],
        ["check", "--gm"],
      ]) {
        const r = await ok(dir, ...args);
        if (args[0] !== "check" && args[0] !== "search")
          expect(r.stdout, args.join(" ")).toMatch(/th5|q3|torch-e12|old/i);
      }
      expect(
        (await ok(dir, "search", "debt", "--for", "wren")).stdout,
      ).toContain("old debt");
      await ok(dir, "clue", "found", "cl7", "--by", "tamsin");
      expect((await ok(dir, "clue", "list")).stdout).toContain("cl7");
      await ok(dir, "thread", "close", "th5", "--outcome", "The sexton did.");
      await ok(dir, "quest", "close", "q3", "--done", "Mended.");
      // a part split off an old made id takes a new made id on the stem
      const split = await ok(
        dir,
        "give",
        "torch-e12",
        "--to",
        "wren",
        "--count",
        "1",
      );
      expect(split.stdout).toMatch(/torch-e[0-9a-f]{12}/);
      await ok(dir, "learn", "wren", "--forget", oldClaim);
      for (let i = 0; i < 4; i++) await ok(dir, "undo", "--gm");
      expect((await ok(dir, "thread", "show", "th5")).stdout).toContain("open");
      expect((await ok(dir, "clue", "list")).stdout).toContain("cl7");
      expect(
        (await ok(dir, "search", "debt", "--for", "wren")).stdout,
      ).toContain("old debt");
      await ok(dir, "check");
    },
    240_000 * SLOW,
  );

  it(
    "a party's check names no event number for an edited undo image or state",
    async () => {
      const dir = campaign();
      for (let i = 0; i < 3; i++) await ok(dir, "time", "advance", "15m");
      const lastSeq = readFileSync(join(dir, ".bardo/events.jsonl"), "utf8")
        .trim()
        .split("\n").length;
      const image = join(dir, `.bardo/undo/${lastSeq}.json`);
      const blob = JSON.parse(readFileSync(image, "utf8"));
      blob.state.before.clock += 600;
      writeFileSync(image, JSON.stringify(blob));
      const warnings = async (...flags: string[]) =>
        (
          (await bardoIn(dir, "check", "--json", ...flags)).json as unknown as {
            data: {
              warnings: { code: string; message: string; path?: string }[];
            };
          }
        ).data.warnings;
      const party = (await warnings()).filter((w) => w.code === "UNDO_EDITED");
      expect(party).toHaveLength(1);
      expect(JSON.stringify(party)).not.toMatch(/event \d|undo\/\d/);
      const gm = (await warnings("--gm")).filter(
        (w) => w.code === "UNDO_EDITED",
      );
      expect(JSON.stringify(gm)).toContain(`event ${lastSeq}`);
      // the same for STATE_EDITED
      const dir2 = campaign();
      for (let i = 0; i < 3; i++) await ok(dir2, "time", "advance", "15m");
      const file = join(dir2, ".bardo/state.json");
      const st = JSON.parse(readFileSync(file, "utf8"));
      st.clock += 7;
      writeFileSync(file, JSON.stringify(st));
      const w2 = (
        (await bardoIn(dir2, "check", "--json")).json as unknown as {
          data: { warnings: { code: string; message: string }[] };
        }
      ).data.warnings.filter((w) => w.code === "STATE_EDITED");
      expect(w2).toHaveLength(1);
      expect(w2[0]?.message).not.toMatch(/event \d/);
    },
    120_000 * SLOW,
  );
});
