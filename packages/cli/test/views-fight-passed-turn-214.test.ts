// #214: a turn that a join passes on (the join event's turnTo) may land on a combatant no party
// member perceives. Twin campaigns that differ only in the GM's note on that combatant give every
// player view the same output, whole, in text and in --json.
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
};
/** Only what differs between twins by design: time stamps and the hashed ids Bardo makes. */
const norm = (s: string) =>
  s.replace(/"ts":"[^"]*"/g, '"ts":"#"').replace(/\bk_[0-9a-f]+/g, "k_#");

const PLAYER_VIEWS = [
  ["history", "-n", "300"],
  ["history", "-n", "300", "--as", "wren"],
  ["history", "-n", "300", "--as", "tamsin"],
  ["scene"],
  ["scene", "--as", "wren"],
  ["check"],
  ["fight"],
  ["brief"],
  ["brief", "--long"],
  ["session", "draft"],
  ["search", "orla"],
  ["search", "cultist"],
  ["search", "abbot"],
  ["search", "round"],
  ["search", "the", "--limit", "50"],
];
const views = async (dir: string) => {
  const out: string[] = [];
  for (const v of PLAYER_VIEWS)
    for (const j of [[], ["--json"]]) {
      const r = await bardoIn(dir, ...v, ...j);
      out.push(`$ ${[...v, ...j].join(" ")}\n${norm(r.stdout + r.stderr)}`);
    }
  return out;
};

/** Wren, the hidden one (brought in by story fiat), then Tamsin; Wren leaves on her turn and rejoins after Tamsin. */
const twin = async (reason: string) => {
  const hidden = "orla";
  const dir = copyExample();
  made.push(join(dir, ".."));
  await ok(dir, "add", "npc", "Orla", "--id", "orla", "--at", "old-mill");
  await ok(dir, "add", "npc", "Vask", "--id", "vask", "--at", "old-mill");
  await bardoIn(dir, "setup", "done");
  await ok(dir, "session", "start");
  await ok(dir, "fight", "start", "wren", "tamsin", "--order", "wren,tamsin");
  await ok(
    dir,
    "fight",
    "join",
    hidden,
    "--after",
    "wren",
    "--force",
    "--reason",
    reason,
  );
  await ok(dir, "fight", "leave", "wren");
  await ok(dir, "fight", "join", "wren", "--after", "tamsin");
  expect((await bardoIn(dir, "fight", "--gm")).stdout).toContain(
    "Round 1: Orla's turn",
  );
  await ok(dir, "fight", "turn");
  return dir;
};

describe("a join passes the turn to a combatant the party does not perceive", () => {
  it(
    "every player view reads alike whatever the GM's note on the combatant says",
    async () => {
      const [a, b] = [
        await twin("a cultist sent her"),
        await twin("she is the abbot's spy"),
      ];
      const [va, vb] = [await views(a), await views(b)];
      for (const [i, v] of va.entries()) expect(vb[i]).toBe(v);
    },
    120_000 * SLOW,
  );
});
