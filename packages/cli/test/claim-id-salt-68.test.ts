// Issue #68: a claim a hidden teller told is named by a tag only the campaign's secret can make,
// so a player who reads the claim id cannot hash a guessed id to confirm who told it.
import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args, "--json");
  expect(r.json?.ok, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(true);
  return r;
};
const legacy = (id: string) =>
  `x${createHash("sha256").update(id).digest("hex").slice(0, 12)}`;
const wrenFile = (dir: string) => join(dir, "knowledge/wren.md");
const tagsIn = (dir: string) =>
  [
    ...readFileSync(wrenFile(dir), "utf8").matchAll(
      /k:told\.(x[0-9a-f]{12})\./g,
    ),
  ].map((m) => m[1]);
const secretOf = (dir: string) => {
  const st = JSON.parse(readFileSync(join(dir, ".bardo/state.json"), "utf8"));
  return st.secret as string;
};
/** A campaign whose hidden pilgrim believes two things about Hollis and has told Wren the first. */
const campaign = async () => {
  const dir = copyExample(false);
  made.push(join(dir, ".."));
  await ok(dir, "learn", "hooded-pilgrim", "Hollis owes the church a debt.");
  await ok(dir, "tell", "hooded-pilgrim", "wren", "--about", "hollis");
  return dir;
};

describe("a hidden teller's tag in claim ids (issue #68)", () => {
  it(
    "is not the bare hash of the id, and is stable across commands",
    async () => {
      const dir = await campaign();
      const [first] = tagsIn(dir);
      expect(first).toBeDefined();
      expect(first).not.toBe(legacy("hooded-pilgrim"));
      await ok(dir, "learn", "hooded-pilgrim", "Hollis fears the miller.");
      await ok(dir, "tell", "hooded-pilgrim", "wren", "--about", "hollis");
      expect(new Set(tagsIn(dir))).toEqual(new Set([first]));
    },
    60_000 * SLOW,
  );

  it(
    "differs between two campaigns for the same id",
    async () => {
      const a = await campaign();
      const b = await campaign();
      expect(tagsIn(a)[0]).not.toBe(tagsIn(b)[0]);
      expect(secretOf(a)).not.toBe(secretOf(b));
    },
    90_000 * SLOW,
  );

  it(
    "keeps matching claims of the old, unsalted form (distrust and a second telling)",
    async () => {
      const dir = await campaign();
      const [tag] = tagsIn(dir);
      const file = readFileSync(wrenFile(dir), "utf8");
      writeFileSync(
        wrenFile(dir),
        file.replaceAll(`told.${tag}.`, `told.${legacy("hooded-pilgrim")}.`),
      );
      // telling the same thing again adds nothing: the old claim counts as held
      const again = await ok(
        dir,
        "tell",
        "hooded-pilgrim",
        "wren",
        "--about",
        "hollis",
      );
      expect(readFileSync(wrenFile(dir), "utf8")).not.toContain(`told.${tag}.`);
      expect(JSON.stringify(again.json)).toContain("ALREADY_TOLD");
      // distrust by teller finds the claim by its old prefix (the log names the new id)
      await ok(dir, "distrust", "wren", "hooded-pilgrim");
      expect(readFileSync(wrenFile(dir), "utf8")).toMatch(
        new RegExp(
          `told\\.${legacy("hooded-pilgrim")}\\.[0-9a-f]{16} .* distrusted`,
        ),
      );
    },
    90_000 * SLOW,
  );

  it(
    "never puts the secret in a party view or in the log",
    async () => {
      const dir = await campaign();
      const secret = secretOf(dir);
      expect(secret).toMatch(/^[0-9a-f]{32}$/);
      const outs: string[] = [];
      const see = async (...args: string[]) => {
        for (const json of [[], ["--json"]]) {
          const r = await bardoIn(dir, ...args, ...json);
          outs.push(r.stdout + r.stderr);
        }
      };
      for (const args of [
        ["scene"],
        ["scene", "--as", "wren"],
        ["brief"],
        ["history", "-n", "50"],
        ["check"],
        ["check", "--gm"],
        ["search", "hollis"],
        ["search", "debt"],
        ["scene", "--as", "tamsin"],
      ])
        await see(...args);
      // the replies of the commands that use the tag, as the party and as the GM read them
      await ok(dir, "learn", "hooded-pilgrim", "Hollis fears the miller.");
      for (const args of [
        ["tell", "hooded-pilgrim", "wren", "--about", "hollis"],
        ["distrust", "wren", "hooded-pilgrim"],
      ]) {
        const r = await bardoIn(dir, ...args, "--json");
        outs.push(r.stdout + r.stderr);
        const t = await bardoIn(dir, ...args, "--gm-reply");
        outs.push(t.stdout + t.stderr);
      }
      // undo is the GM's: its reply names real events, and no party view carries it
      await ok(dir, "undo", "--gm");
      await ok(dir, "undo", "--gm");
      for (const o of outs) expect(o).not.toContain(secret);
      expect(
        readFileSync(join(dir, ".bardo/events.jsonl"), "utf8"),
      ).not.toContain(secret);
      if (existsSync(wrenFile(dir)))
        expect(readFileSync(wrenFile(dir), "utf8")).not.toContain(secret);
      // nor on disk anywhere but state.json: the undo images and the entity index
      const walk = (d: string): string[] =>
        readdirSync(d).flatMap((n) => {
          const f = join(d, n);
          return statSync(f).isDirectory() ? walk(f) : [f];
        });
      for (const f of walk(join(dir, ".bardo")))
        if (basename(f) !== "state.json" && basename(f) !== "pending.json")
          expect(readFileSync(f, "utf8"), f).not.toContain(secret);
      // undoing the telling keeps the secret, so a later tag stays the same
      await ok(dir, "undo", "--gm");
      expect(secretOf(dir)).toBe(secret);
    },
    120_000 * SLOW,
  );

  it(
    "refuses a tell and a distrust of a teller when the stored secret is not one, and check --gm warns (never in the party's check)",
    async () => {
      const dir = await campaign();
      const path = join(dir, ".bardo/state.json");
      // a command that makes an id (a claim's) needs the secret too, so it is taught before
      await ok(dir, "learn", "hooded-pilgrim", "Hollis fears the miller.");
      const st = JSON.parse(readFileSync(path, "utf8"));
      writeFileSync(path, `${JSON.stringify({ ...st, secret: "ZZ" })}\n`);
      const code = async (...args: string[]) =>
        (await bardoIn(dir, ...args, "--json")).json as {
          error?: { code: string; message: string };
          data?: { warnings?: { code: string }[] };
          warnings?: { code: string }[];
        };
      const t = await code(
        "tell",
        "hooded-pilgrim",
        "wren",
        "--about",
        "hollis",
      );
      expect(t.error?.code).toBe("BAD_CAMPAIGN");
      expect(t.error?.message).toContain(".bardo/state.json");
      expect(t.error?.message).toContain("secret");
      expect(
        (await code("distrust", "wren", "hooded-pilgrim")).error?.code,
      ).toBe("BAD_CAMPAIGN");
      // nothing was replaced
      expect(JSON.parse(readFileSync(path, "utf8")).secret).toBe("ZZ");
      const gm = await bardoIn(dir, "check", "--gm");
      expect(gm.stdout + gm.stderr).toContain("SECRET_INVALID");
      const party = await bardoIn(dir, "check");
      expect(party.stdout + party.stderr).not.toMatch(/SECRET_INVALID|secret/);
      // a missing key is still made on first use
      delete st.secret;
      writeFileSync(path, `${JSON.stringify(st)}\n`);
      await ok(dir, "tell", "hooded-pilgrim", "wren", "--about", "hollis");
      expect(secretOf(dir)).toMatch(/^[0-9a-f]{32}$/);
    },
    120_000 * SLOW,
  );
});
