// bardo rules put (#240): the rule files a game master used to write by hand (advancement,
// creation, activity, supplies, the calendar), written as drafts that wait for rules approve.
import { readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample, snapshot } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const code = async (dir: string, ...args: string[]) =>
  (
    (await bardoIn(dir, ...args, "--json")).json?.error as
      | { code?: string }
      | undefined
  )?.code;
const put = (dir: string, kind: string, text: string, ...more: string[]) =>
  bardoIn(dir, "rules", "put", kind, ...more, `--text=${text}`, "--json");
const read = (dir: string, path: string) =>
  readFileSync(join(dir, path), "utf8");

const ADVANCEMENT = `---
bardo: advancement
id: advancement
levels:
  - 2 at 10: counter hp +2; stat grit +1
---

A level at 10 experience, in the GM's own words.
`;
const CREATION = `---
bardo: creation
id: making
stats:
  - grit: 2d6
  - luck: 0..3
points: 3
counters:
  - hp: 10
---

Roll grit, buy luck, in the GM's own words.
`;
const ACTIVITY = `---
bardo: activity
id: training
name: "Sword training"
check: notice
every: week
cost:
  - self supplies -2
results:
  - success: self skill +1
  - clue: self skill +1
  - nothing: self gains sore for 1d
---

A week with the old sergeant.
`;
const SUPPLIES = `---
bardo: supplies
id: supplies
stock: packs
spend:
  - rations: 1
low: 2
---

A day on the road eats a day's rations.
`;
const CALENDAR = `# Calendar
<!-- bardo:calendar v1 -->
hours per day: 24
start: 412 | 2 | 14
leap: none

## Months
- Thawmonth | 30
- Sowing | 30

## Weekdays
- Moonday
- Hearthday
`;

interface Kind {
  readonly kind: string;
  readonly id: string | null;
  readonly path: string;
  readonly text: string;
  readonly broken: string;
  readonly refusal: RegExp;
  /** A change that keeps the text valid. */
  readonly edit: readonly [string, string];
  /** Sets up what the reader needs, then says whether the reader uses the rule. */
  readonly prepare: (dir: string) => Promise<void>;
  readonly used: (dir: string) => Promise<boolean>;
}

const KINDS: readonly Kind[] = [
  {
    kind: "advancement",
    id: "advancement",
    path: "rules/advancement.md",
    text: ADVANCEMENT,
    broken: ADVANCEMENT.replace("counter hp +2", "counter level +1"),
    edit: ["in the GM's", "in the GM's own, plainer"],
    refusal: /\[BAD_GAIN\] \(line 5\)/,
    prepare: async () => {},
    used: async (dir) =>
      (await code(dir, "xp", "wren", "12")) === undefined &&
      (await code(dir, "advance", "wren")) === undefined,
  },
  {
    kind: "creation",
    id: "making",
    path: "rules/making.md",
    text: CREATION,
    broken: CREATION.replace("luck: 0..3", "luck: 3..0"),
    edit: ["in the GM's", "in the GM's own, plainer"],
    refusal: /\[BAD_STAT\] \(line 6\)/,
    prepare: async () => {},
    used: async (dir) =>
      (await code(dir, "create", "ana", "Ana", "--assign", "luck=2")) ===
      undefined,
  },
  {
    kind: "activity",
    id: "training",
    path: "rules/training.md",
    text: ACTIVITY,
    broken: ACTIVITY.replace("every: week", "every: fortnight"),
    edit: ["A week with", "Two weeks with"],
    refusal: /\[BAD_PERIOD\] \(line 6\)/,
    prepare: async (dir) => {
      await ok(dir, "module", "on", "downtime");
      await ok(dir, "rules", "approve", "notice");
      await ok(dir, "counter", "wren", "supplies", "=5");
      await ok(dir, "counter", "wren", "skill", "=0");
    },
    used: async (dir) =>
      (await code(dir, "downtime", "wren", "training", "--for", "7d")) ===
      undefined,
  },
  {
    kind: "supplies",
    id: "supplies",
    path: "rules/supplies.md",
    text: SUPPLIES,
    broken: SUPPLIES.replace("rations: 1", "rations: 0"),
    edit: ["A day on", "Each day on"],
    refusal: /\[BAD_SUPPLY\] \(line 6\)/,
    prepare: async (dir) => {
      await ok(dir, "module", "on", "exploration");
      await ok(dir, "setup", "done");
      await ok(dir, "move", "wren", "tamsin", "--to", "square");
      await ok(dir, "move", "wren", "tamsin", "--to", "old-mill");
      await ok(
        dir,
        "add",
        "thing",
        "The packs",
        "--id",
        "packs",
        "--at",
        "wren",
        "--counter",
        "rations=5",
      );
    },
    used: async (dir) => {
      await ok(dir, "travel", "wren", "tamsin", "--to", "ford");
      return /rations: 4/.test(read(dir, "things/packs.md"));
    },
  },
  {
    kind: "calendar",
    id: null,
    path: "rules/world/calendar.md",
    text: CALENDAR,
    broken: CALENDAR.replace("hours per day: 24", "hours per day: many"),
    edit: ["start: 412", "start: 413"],
    refusal: /The calendar does not read \(BAD_FIELD\)/,
    prepare: async (dir) => {
      unlinkSync(join(dir, "rules/world/calendar.md"));
    },
    used: async (dir) =>
      /Sowing/.test((await ok(dir, "time")).stdout) &&
      !/Day 1, 00:00/.test((await ok(dir, "time")).stdout),
  },
];

const campaign = () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  return dir;
};

describe.each(KINDS)("rules put $kind", (k) => {
  const id = k.id ?? "calendar";

  it("refuses text bardo check would refuse, with check's own findings, and writes nothing", async () => {
    const dir = campaign();
    await k.prepare(dir);
    const before = snapshot(dir, false);
    const r = await put(dir, k.kind, k.broken);
    expect(r.code).toBe(1);
    expect(r.json?.error).toMatchObject({ code: "BAD_RULE" });
    const message = String(
      (r.json?.error as { message: string } | undefined)?.message,
    );
    expect(message).toMatch(k.refusal);
    expect(snapshot(dir, false)).toEqual(before);
    // the same text, put in place by hand: check says the same
    const twin = campaign();
    await k.prepare(twin);
    const { writeFileSync } = await import("node:fs");
    writeFileSync(join(twin, k.path), k.broken);
    const found = await bardoIn(twin, "check");
    expect(found.stdout).toContain(message.replace(/\.$/, ""));
  });

  it("writes the draft where its reader looks, which the reader ignores until rules approve", async () => {
    const dir = campaign();
    await k.prepare(dir);
    const r = await put(dir, k.kind, k.text, ...(k.id ? [k.id] : []));
    expect(r.json?.ok, r.stdout + r.stderr).toBe(true);
    expect(r.json?.data).toEqual({
      kind: k.kind,
      id,
      status: "draft",
      path: k.path,
    });
    const file = read(dir, k.path);
    expect(file).toContain("status: draft");
    expect(file.replace(/\r?\nstatus: draft/, "")).toBe(k.text);
    expect(await k.used(dir)).toBe(false);
    // the campaign reads as sound, and nothing was edited by hand
    const c = await bardoIn(dir, "check", "--json");
    expect(c.json?.ok, c.stdout).toBe(true);
    expect(read(dir, k.path)).toBe(file);
  });

  it(
    "is used once the player approves it, and approving again changes nothing",
    async () => {
      const dir = campaign();
      await k.prepare(dir);
      await ok(dir, "rules", "put", k.kind, `--text=${k.text}`);
      const a = await ok(dir, "rules", "approve", id);
      expect(a.stdout).toContain(`Approved the ${k.kind} rule ${id}`);
      expect(read(dir, k.path)).toContain("status: approved");
      expect(await k.used(dir)).toBe(true);
      const again = await ok(dir, "rules", "approve", id);
      expect(again.stdout).toContain("already approved");
      expect((await bardoIn(dir, "check", "--json")).json?.ok).toBe(true);
    },
    60_000 * SLOW,
  );

  it("takes a drafted rule back by undo, and a new draft replaces a draft but never a rule in use", async () => {
    const dir = campaign();
    await k.prepare(dir);
    const before = snapshot(dir);
    await ok(dir, "rules", "put", k.kind, `--text=${k.text}`);
    await ok(dir, "undo", "--gm");
    expect(snapshot(dir)).toEqual(before);
    await ok(dir, "rules", "put", k.kind, `--text=${k.text}`);
    const edited = k.text.replace(k.edit[0], k.edit[1]);
    const second = await put(dir, k.kind, edited);
    expect(second.json?.ok, second.stdout).toBe(true);
    expect(read(dir, k.path)).toContain(k.edit[1]);
    await ok(dir, "rules", "approve", id);
    const inUse = snapshot(dir);
    expect((await put(dir, k.kind, k.text)).json?.error).toMatchObject({
      code: "RULE_EXISTS",
    });
    expect(snapshot(dir)).toEqual(inUse);
  });

  it("shows the party the rule's id and path, never its text", async () => {
    const dir = campaign();
    await k.prepare(dir);
    const r = await ok(dir, "rules", "put", k.kind, `--text=${k.text}`);
    await ok(dir, "rules", "approve", id);
    const seen = [
      r.stdout,
      (await ok(dir, "history")).stdout,
      (await ok(dir, "rules")).stdout,
    ].join("\n");
    expect(seen).not.toContain("GM's own words");
    expect(seen).not.toContain("packs");
  });
});

describe("rules put, as a whole", () => {
  it("names the kinds, and takes no other", async () => {
    const dir = campaign();
    const before = snapshot(dir, false);
    expect((await put(dir, "table", ADVANCEMENT)).json?.error).toMatchObject({
      code: "USAGE",
    });
    expect(snapshot(dir, false)).toEqual(before);
  });

  it("leaves the status line to Bardo, and an id that does not match the text to the player", async () => {
    const dir = campaign();
    const before = snapshot(dir, false);
    const marked = ADVANCEMENT.replace("levels:", "status: approved\nlevels:");
    expect((await put(dir, "advancement", marked)).json?.error).toMatchObject({
      code: "BAD_RULE",
    });
    expect(
      (await put(dir, "advancement", ADVANCEMENT, "other")).json?.error,
    ).toMatchObject({ code: "BAD_INPUT" });
    expect(snapshot(dir, false)).toEqual(before);
  });

  it("keeps one advancement rule, and one supplies rule, per campaign", async () => {
    const dir = campaign();
    await ok(dir, "rules", "put", "advancement", `--text=${ADVANCEMENT}`);
    const other = ADVANCEMENT.replace("id: advancement", "id: other");
    const before = snapshot(dir, false);
    expect((await put(dir, "advancement", other)).json?.error).toMatchObject({
      code: "RULE_EXISTS",
    });
    expect(snapshot(dir, false)).toEqual(before);
  });

  it("is refused while the module whose reader uses the rule is off", async () => {
    const dir = campaign();
    const before = snapshot(dir, false);
    expect((await put(dir, "activity", ACTIVITY)).json?.error).toMatchObject({
      code: "MODULE_OFF",
    });
    expect((await put(dir, "supplies", SUPPLIES)).json?.error).toMatchObject({
      code: "MODULE_OFF",
    });
    expect(snapshot(dir, false)).toEqual(before);
  });

  it("refuses to put over the calendar a campaign already uses", async () => {
    const dir = campaign();
    const before = snapshot(dir, false);
    expect((await put(dir, "calendar", CALENDAR)).json?.error).toMatchObject({
      code: "RULE_EXISTS",
    });
    expect(snapshot(dir, false)).toEqual(before);
  });

  it("leaves a check's own draft and approval as they were", async () => {
    const dir = campaign();
    await ok(dir, "rules", "put", "advancement", `--text=${ADVANCEMENT}`);
    const list = (await ok(dir, "rules", "--json")).json?.data as {
      rules: { id: string; status: string }[];
    };
    expect(list.rules.map((r) => [r.id, r.status])).toContainEqual([
      "notice",
      "draft",
    ]);
    await ok(dir, "rules", "approve", "notice");
    expect(await code(dir, "rules", "approve", "no-such-rule")).toBe(
      "UNKNOWN_CHECK",
    );
  });
});
