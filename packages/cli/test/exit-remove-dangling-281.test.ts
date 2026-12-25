// An exit whose target place does not exist can be removed with a command, and a refusal names
// the id that is really missing (issue #281).
import { cpSync, readFileSync, rmSync } from "node:fs";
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
  return r;
};
const exitsOf = (dir: string, id: string) =>
  readFileSync(join(dir, "places", `${id}.md`), "utf8");
const campaign = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await ok(
    dir,
    "add",
    "place",
    "Fen",
    "--id",
    "fen",
    "--exit",
    "marsh-path:15",
  );
  await ok(dir, "add", "place", "The Marsh Path", "--text", "m");
  return dir;
};

describe("exit --remove of an exit that leads nowhere", () => {
  it(
    "removes it when only the from place exists, with and without --both",
    async () => {
      for (const extra of [[], ["--both"], ["--gm-reply"]]) {
        const dir = await campaign();
        expect(exitsOf(dir, "fen")).toContain("marsh-path");
        await ok(dir, "exit", "fen", "marsh-path", "--remove", ...extra);
        expect(exitsOf(dir, "fen")).not.toContain("marsh-path");
        await ok(dir, "check");
      }
    },
    120_000 * SLOW,
  );

  it(
    "names the id that is missing: the typed target, or the from place",
    async () => {
      const dir = await campaign();
      const gone = await bardoIn(
        dir,
        "exit",
        "fen",
        "nowhere",
        "--remove",
        "--gm-reply",
      );
      expect(gone.code).toBe(2);
      expect(gone.stderr + gone.stdout).toContain("“nowhere”");
      const noFrom = await bardoIn(
        dir,
        "exit",
        "zzz",
        "marsh-path",
        "--remove",
        "--gm-reply",
      );
      expect(noFrom.stderr + noFrom.stdout).toContain("“zzz”");
      const add = await bardoIn(
        dir,
        "exit",
        "fen",
        "marsh-path",
        "--minutes",
        "3",
        "--gm-reply",
      );
      expect(add.stderr + add.stdout).toContain("“marsh-path”");
    },
    120_000 * SLOW,
  );

  it(
    "the DANGLING_EXIT warning says to add the place with that id or remove the exit",
    async () => {
      const dir = copyExample();
      made.push(join(dir, ".."));
      const r = await ok(
        dir,
        "add",
        "place",
        "Fen",
        "--id",
        "fen",
        "--exit",
        "marsh-path:15",
      );
      const text = r.stdout + r.stderr;
      expect(text).toContain("--id marsh-path");
      expect(text).toContain("bardo exit fen marsh-path --remove");
    },
    120_000 * SLOW,
  );
});

/** The whole reply: exit code, stdout, stderr and the --json line. */
const reply = async (dir: string, args: readonly string[]) => {
  const out: string[] = [];
  // each format on the campaign as it was: a removal succeeds only once
  const copy = `${dir}-json`;
  cpSync(dir, copy, { recursive: true });
  for (const json of [[], ["--json"]]) {
    const r = await bardoIn(json.length ? copy : dir, ...args, ...json);
    out.push(
      `${r.code}\n${r.stdout}\n${r.stderr}`.replace(/"ts":"[^"]*"/g, ""),
    );
  }
  return out.join("\n--json--\n");
};
const VIEWS = [
  ["scene"],
  ["history", "-n", "100"],
  ["map"],
  ["brief", "--long"],
];
const views = async (dir: string) =>
  (await Promise.all(VIEWS.map((v) => reply(dir, v)))).join("\n");

/**
 * Twins: in one, the inn leads to `vault`, a secret place the party has not found (which has the
 * exits in `back`); in the other, the same exit leads to an id no place has.
 */
const twin = async (
  secret: boolean,
  back: readonly string[] = [],
  partyAway = false,
) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await ok(dir, "module", "on", "exploration");
  await ok(dir, "add", "place", "Vault", "--id", "vault", "--gm");
  await ok(dir, "exit", "lantern-inn", "vault", "--minutes", "3");
  for (const to of back) await ok(dir, "exit", "vault", to, "--minutes", "3");
  if (partyAway) await ok(dir, "move", "wren", "tamsin", "--to", "square");
  if (!secret) {
    rmSync(join(dir, "places", "vault.md"));
    await ok(dir, "check", "--accept");
  }
  return dir;
};

describe("exit --remove of a way into a secret place reads as one to an id nothing has", () => {
  for (const flags of [[], ["--both"]])
    it(
      `${["exit lantern-inn vault --remove", ...flags].join(" ")}, where the secret place has no way back: same reply, same party views, same file`,
      async () => {
        const args = ["exit", "lantern-inn", "vault", "--remove", ...flags];
        const [a, b] = [
          await twin(true, [], true),
          await twin(false, [], true),
        ];
        expect(await reply(a, args)).toBe(await reply(b, args));
        expect(await views(a)).toBe(await views(b));
        expect(exitsOf(a, "lantern-inn")).toBe(exitsOf(b, "lantern-inn"));
      },
      240_000 * SLOW,
    );

  it(
    "--both takes the way back too where there is one, and says so to the GM",
    async () => {
      const dir = await twin(true, ["lantern-inn"]);
      await ok(dir, "exit", "lantern-inn", "vault", "--remove", "--both");
      expect(exitsOf(dir, "lantern-inn")).not.toContain("vault");
      expect(exitsOf(dir, "vault")).not.toContain("lantern-inn");
    },
    120_000 * SLOW,
  );

  it(
    "with the party where the way leaves from: a way it sees is shown removed, a way into a secret place is not",
    async () => {
      const secret = await twin(true);
      const seen = await twin(false);
      expect((await ok(seen, "scene")).stdout).toContain("vault");
      expect((await ok(secret, "scene")).stdout).not.toContain("vault");
      const args = ["exit", "lantern-inn", "vault", "--remove"];
      expect((await ok(secret, ...args)).stdout).toContain(
        "No party member saw it",
      );
      const shown = (await ok(seen, ...args)).stdout;
      expect(shown).not.toContain("No party member saw it");
      expect(shown).toContain("vault");
      expect((await ok(seen, "scene")).stdout).not.toContain("vault");
    },
    120_000 * SLOW,
  );

  it(
    "--both keeps NO_EXIT for a public place with no way back, and removes nothing",
    async () => {
      const dir = copyExample();
      made.push(join(dir, ".."));
      await ok(dir, "add", "place", "Fen", "--id", "fen", "--exit", "marsh");
      await ok(dir, "add", "place", "Marsh", "--id", "marsh");
      const before = exitsOf(dir, "fen");
      for (const extra of [[], ["--gm-reply"]]) {
        const r = await bardoIn(
          dir,
          "exit",
          "fen",
          "marsh",
          "--remove",
          "--both",
          ...extra,
        );
        expect(r.code).toBe(2);
        if (extra.length) expect(r.stdout + r.stderr).toContain("NO_EXIT");
      }
      expect(exitsOf(dir, "fen")).toBe(before);
    },
    120_000 * SLOW,
  );
});

describe("an exit from or to a secret place, in the party's reply", () => {
  it(
    "succeeds as add npc --at and add thing --at do: only a refusal is read as a miss's, and the party is shown nothing",
    async () => {
      for (const args of [
        ["exit", "vault", "lantern-inn", "--remove"],
        ["exit", "lantern-inn", "vault", "--minutes", "9"],
      ]) {
        const dir = await twin(true, ["lantern-inn"]);
        const r = await ok(dir, ...args);
        expect(r.stdout, args.join(" ")).toContain("No party member saw it");
        const miss = await bardoIn(
          dir,
          ...args.map((a) => (a === "vault" ? "nonesuch" : a)),
        );
        expect(miss.code, args.join(" ")).toBe(2);
      }
    },
    120_000 * SLOW,
  );
});
