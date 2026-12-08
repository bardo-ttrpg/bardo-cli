// M14 part 1: hidden ways and secret places (the exploration module; the hiding is core secrecy).
import { readFileSync, writeFileSync } from "node:fs";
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
const code = async (dir: string, ...args: string[]) =>
  (
    (await bardoIn(dir, ...args, "--json")).json?.error as
      | { code?: string }
      | undefined
  )?.code;
const campaign = async (on = true) => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  if (on) await ok(dir, "module", "on", "exploration");
  await ok(dir, "setup", "done");
  return dir;
};

/** Every party view the twins compare, in text and --json, with the revision normalized. */
const PLAYER_VIEWS = [
  ["scene"],
  ["scene", "--as", "wren"],
  ["scene", "--as", "tamsin"],
  ["history", "-n", "100"],
  ["history", "--as", "wren"],
  ["brief", "--long"],
  ["search", "cellar"],
  ["search", "vault"],
  ["route", "wren", "--to", "square"],
  ["route", "wren", "tamsin", "--to", "old-mill"],
  ["map"],
  ["map", "--as", "tamsin"],
  ["map", "--svg", "twin.svg"],
  ["weather"],
  ["session", "draft"],
];
const views = async (dir: string) => {
  const out: string[] = [];
  for (const v of PLAYER_VIEWS)
    for (const json of [[], ["--json"]])
      out.push(
        (await bardoIn(dir, ...v, ...json)).stdout
          .replace(/"revision":\d+/g, "")
          .replace(/"ts":"[^"]*"/g, "")
          // event numbers count the GM's events too
          .replace(/"(seq|sinceEvent|undoes)":\d+/g, '"$1":N')
          .replace(/\bev-\d+/g, "ev-N")
          .replace(/^(\s*)\d+ (?=[a-z])/gm, "$1N "),
      );
  // the map's picture, too (written by map --svg above)
  out.push(readFileSync(join(dir, "twin.svg"), "utf8"));
  return out;
};

/** The hidden cellar under the inn, and a secret vault behind it. */
const hideCellar = async (dir: string) => {
  await ok(dir, "add", "place", "The Cellar", "--id", "cellar");
  await ok(dir, "exit", "lantern-inn", "cellar", "--minutes", "1", "--gm");
  await ok(dir, "exit", "cellar", "lantern-inn", "--minutes", "1");
  await ok(dir, "add", "place", "The Vault", "--id", "vault", "--gm");
  await ok(dir, "exit", "cellar", "vault", "--minutes", "2", "--both");
};

describe("hidden ways and secret places", () => {
  it(
    "the exploration module is off by default: its commands and --gm ways refuse MODULE_OFF",
    async () => {
      const dir = await campaign(false);
      expect(await code(dir, "discover", "square")).toBe("MODULE_OFF");
      expect(await code(dir, "hide", "square")).toBe("MODULE_OFF");
      expect(await code(dir, "exit", "lantern-inn", "old-mill", "--gm")).toBe(
        "MODULE_OFF",
      );
      expect(
        await code(dir, "exit", "lantern-inn", "old-mill", "--kind", "road"),
      ).toBe("MODULE_OFF");
      expect(await code(dir, "add", "place", "Vault", "--gm")).toBe(
        "MODULE_OFF",
      );
      // a plain exit is core
      await ok(dir, "exit", "lantern-inn", "old-mill", "--minutes", "30");
      expect((await ok(dir, "scene")).stdout).toContain("The Old Mill");
      expect((await ok(dir, "module")).stdout).toMatch(/exploration/i);
    },
    60_000 * SLOW,
  );

  it(
    "a hidden way is in no party view, route or move until it is discovered; the GM's refusal says why",
    async () => {
      const dir = await campaign();
      await hideCellar(dir);
      expect(
        readFileSync(join(dir, "places/lantern-inn.md"), "utf8"),
      ).toContain("  - cellar: 1 hidden");
      expect(readFileSync(join(dir, "places/vault.md"), "utf8")).toContain(
        "hidden: true",
      );
      for (const v of [["scene"], ["scene", "--as", "wren"]])
        expect((await ok(dir, ...v)).stdout).not.toContain("Cellar");
      expect((await ok(dir, "scene", "--gm")).stdout).toContain(
        "The Cellar [cellar] (1 min) [hidden way]",
      );
      expect(await code(dir, "move", "wren", "--to", "cellar")).toBe("NO_EXIT");
      expect(
        await code(dir, "move", "wren", "--to", "cellar", "--gm-reply"),
      ).toBe("HIDDEN_WAY");
      expect(await code(dir, "travel", "wren", "--to", "cellar")).toBe(
        "NO_ROUTE",
      );
      expect(
        await code(dir, "travel", "wren", "--to", "cellar", "--gm-reply"),
      ).toBe("HIDDEN_WAY");
      // a secret place the party never found reads as no place at all
      expect(await code(dir, "travel", "wren", "--to", "vault")).toBe(
        "UNKNOWN_ENTITY",
      );
      // the GM may move an NPC through it
      await ok(dir, "move", "hollis", "--to", "cellar");
      await ok(dir, "move", "hollis", "--to", "lantern-inn");
      // found by a check: everyone there learns it
      const found = await ok(
        dir,
        "discover",
        "cellar",
        "--by",
        "wren",
        "--reason",
        "a draught under the floorboards",
      );
      expect(found.stdout).toContain(
        "Wren found a hidden way from The Lantern Inn to The Cellar.",
      );
      expect((await ok(dir, "scene", "--as", "tamsin")).stdout).toContain(
        "The Cellar",
      );
      expect((await ok(dir, "history")).stdout).toContain(
        "Wren found a hidden way from The Lantern Inn to The Cellar (a draught under the floorboards)",
      );
      await ok(dir, "move", "wren", "--to", "cellar");
      // the vault is still secret: no way to it shows from the cellar
      expect((await ok(dir, "scene", "--as", "wren")).stdout).not.toContain(
        "Vault",
      );
      expect(await code(dir, "discover", "cellar", "--by", "tamsin")).toBe(
        "NOTHING_HIDDEN",
      );
      // undo takes the discovery back with its event
      await ok(dir, "move", "wren", "--to", "lantern-inn");
      await ok(dir, "undo");
      await ok(dir, "undo");
      await ok(dir, "undo");
      expect((await ok(dir, "scene")).stdout).not.toContain("Cellar");
    },
    120_000 * SLOW,
  );

  it(
    "telling passes a hidden way on; a character elsewhere does not learn it",
    async () => {
      const dir = await campaign();
      await hideCellar(dir);
      await ok(dir, "move", "tamsin", "--to", "square");
      await ok(dir, "discover", "cellar", "--by", "wren");
      expect((await ok(dir, "scene", "--as", "wren")).stdout).toContain(
        "Cellar",
      );
      await ok(dir, "move", "tamsin", "--to", "lantern-inn");
      // the party knows the way (Wren found it), so its refusal says Tamsin has not (issue #77)
      expect(await code(dir, "move", "tamsin", "--to", "cellar")).toBe(
        "HIDDEN_WAY",
      );
      await ok(dir, "tell", "wren", "tamsin", "--about", "cellar");
      await ok(dir, "move", "tamsin", "--to", "cellar");
    },
    120_000 * SLOW,
  );

  it(
    "a secret place is discovered whole; hide refuses a place the party knows of",
    async () => {
      const dir = await campaign();
      await hideCellar(dir);
      expect(await code(dir, "hide", "square")).toBe("PARTY_KNOWS");
      await ok(dir, "add", "place", "The Moor", "--id", "moor");
      const hid = await ok(dir, "hide", "moor");
      expect(hid.stdout).toContain("GM VIEW");
      expect(readFileSync(join(dir, "places/moor.md"), "utf8")).toContain(
        "hidden: true",
      );
      await ok(dir, "discover", "cellar", "--by", "wren");
      await ok(dir, "move", "wren", "tamsin", "--to", "cellar");
      const found = await ok(dir, "discover", "vault");
      expect(found.stdout).toContain(
        "The party found the secret place The Vault",
      );
      expect((await ok(dir, "scene")).stdout).toContain("The Vault");
      await ok(dir, "move", "wren", "--to", "vault");
    },
    120_000 * SLOW,
  );

  it(
    "twins that differ only in a hidden way and a secret place read alike in every party view until discovery",
    async () => {
      const twin = async (secret: boolean) => {
        const dir = await campaign();
        await ok(dir, "add", "place", "The Cellar", "--id", "cellar");
        if (secret) {
          await ok(
            dir,
            "exit",
            "lantern-inn",
            "cellar",
            "--minutes",
            "1",
            "--gm",
          );
          await ok(dir, "add", "place", "The Vault", "--id", "vault", "--gm");
          await ok(dir, "exit", "square", "vault", "--minutes", "5", "--gm");
          await ok(dir, "exit", "old-mill", "vault", "--minutes", "5");
        }
        await ok(dir, "move", "wren", "tamsin", "--to", "square");
        await ok(dir, "travel", "wren", "tamsin", "--to", "old-mill");
        await ok(dir, "travel", "wren", "tamsin", "--to", "lantern-inn");
        return dir;
      };
      const [a, b] = [await twin(false), await twin(true)];
      expect(await views(b)).toEqual(await views(a));
      await ok(b, "discover", "cellar", "--by", "wren");
      expect((await ok(b, "scene")).stdout).toContain("Cellar");
    },
    240_000 * SLOW,
  );

  it(
    "check names a secret that is a word exploration now prints (a kind of way) as no longer hideable",
    async () => {
      const dir = await campaign();
      await ok(
        dir,
        "add",
        "npc",
        "Guide",
        "--at",
        "square",
        "--text",
        "x",
        "--secret",
        "s=trail",
      );
      const w = (
        ((await ok(dir, "check", "--json")).json?.data ?? { warnings: [] }) as {
          warnings: { code: string; path?: string }[];
        }
      ).warnings.filter((x) => x.path?.includes("guide"));
      expect(w.map((x) => x.code)).toContain("SECRET_NOW_UNHIDEABLE");
    },
    60_000 * SLOW,
  );

  it(
    "an older campaign's hidden: line on a thing stays an unknown line, as before",
    async () => {
      const dir = await campaign();
      const file = join(dir, "things/brass-key.md");
      writeFileSync(
        file,
        readFileSync(file, "utf8").replace(
          "at: old-mill",
          "at: old-mill\nhidden: true",
        ),
      );
      await ok(dir, "check", "--accept");
      await ok(dir, "set", "brass-key", 'colour="green"', "--gm");
      expect(readFileSync(file, "utf8")).toContain("hidden: true");
    },
    60_000 * SLOW,
  );

  it(
    "an NPC's move to a secret place the party has not found never names it in the party's reply, and still goes by a real exit (issue #112)",
    async () => {
      const dir = await campaign();
      await ok(dir, "add", "place", "The Sunken Vault", "--gm", "--id", "cave");
      const json = await bardoIn(
        dir,
        "move",
        "hollis",
        "--to",
        "cave",
        "--json",
      );
      expect((json.json?.error as { code?: string } | undefined)?.code).toBe(
        "UNKNOWN_ENTITY",
      );
      expect(
        (json.json?.error as { message?: string } | undefined)?.message,
      ).toBe("No place has the id “cave”.");
      expect(json.stdout + json.stderr).not.toContain("Sunken Vault");
      const text = await bardoIn(dir, "move", "hollis", "--to", "cave");
      expect(text.stdout + text.stderr).not.toContain("Sunken Vault");
      const gm = await bardoIn(
        dir,
        "move",
        "hollis",
        "--to",
        "cave",
        "--gm-reply",
      );
      expect(gm.stdout + gm.stderr).toContain("The Sunken Vault");
      await ok(
        dir,
        "exit",
        "lantern-inn",
        "cave",
        "--minutes",
        "2",
        "--both",
        "--gm",
      );
      const taken = await ok(dir, "move", "hollis", "--to", "cave");
      expect(taken.stdout).toContain("Hollis leaves.");
      expect(taken.stdout + taken.stderr).not.toContain("Sunken Vault");
    },
    60_000 * SLOW,
  );

  it(
    "an NPC's refused move names a secret place once the party has discovered it (issue #112)",
    async () => {
      const dir = await campaign();
      await ok(dir, "add", "place", "The Sunken Vault", "--gm", "--id", "cave");
      await ok(
        dir,
        "exit",
        "lantern-inn",
        "cave",
        "--minutes",
        "2",
        "--both",
        "--gm",
      );
      await ok(dir, "move", "hooded-pilgrim", "--to", "square");
      expect(await code(dir, "move", "hooded-pilgrim", "--to", "cave")).toBe(
        "UNKNOWN_ENTITY",
      );
      await ok(dir, "discover", "cave", "--by", "wren");
      const known = await bardoIn(
        dir,
        "move",
        "hooded-pilgrim",
        "--to",
        "cave",
        "--json",
      );
      expect((known.json?.error as { code?: string } | undefined)?.code).toBe(
        "NO_EXIT",
      );
      expect(known.stdout).toContain("The Sunken Vault");
    },
    60_000 * SLOW,
  );

  it(
    "refusals of an NPC's move or journey to a secret place the party has not found read as no such place (issue #117)",
    async () => {
      const dir = await campaign();
      await ok(dir, "add", "place", "The Sunken Vault", "--gm", "--id", "cave");
      // already there
      await ok(
        dir,
        "move",
        "hollis",
        "--to",
        "cave",
        "--force",
        "--reason",
        "fiat",
        "--gm-reply",
      );
      expect(await code(dir, "move", "hollis", "--to", "cave")).toBe(
        "UNKNOWN_ENTITY",
      );
      expect(await code(dir, "travel", "hollis", "--to", "cave")).toBe(
        "UNKNOWN_ENTITY",
      );
      const there = await bardoIn(dir, "move", "hollis", "--to", "cave");
      expect(there.stdout + there.stderr).not.toContain("Sunken Vault");
      expect(
        await code(dir, "move", "hollis", "--to", "cave", "--gm-reply"),
      ).toBe("ALREADY_THERE");
      // no route
      expect(await code(dir, "travel", "hooded-pilgrim", "--to", "cave")).toBe(
        "UNKNOWN_ENTITY",
      );
      expect(
        await code(
          dir,
          "travel",
          "hooded-pilgrim",
          "--to",
          "cave",
          "--gm-reply",
        ),
      ).toBe("NO_ROUTE");
      // a party character stands in it: the party's scene shows the place, so its refusal may name it
      await ok(
        dir,
        "move",
        "wren",
        "--to",
        "cave",
        "--force",
        "--reason",
        "fiat",
      );
      const tamsin = await bardoIn(
        dir,
        "move",
        "tamsin",
        "--to",
        "cave",
        "--json",
      );
      expect((tamsin.json?.error as { code?: string } | undefined)?.code).toBe(
        "HIDDEN_WAY",
      );
      expect(tamsin.stdout).toContain("Tamsin");
    },
    60_000 * SLOW,
  );

  it(
    "an NPC that starts in or passes through a secret place the party has not found: no reply names the place (issue #117)",
    async () => {
      const dir = await campaign();
      await ok(dir, "add", "place", "The Sunken Vault", "--gm", "--id", "cave");
      await ok(dir, "add", "place", "Far Cove", "--id", "cove");
      await ok(dir, "exit", "cave", "cove", "--gm");
      await ok(dir, "exit", "lantern-inn", "cave", "--minutes", "2", "--gm");
      const secret = (r: { stdout: string; stderr: string }) =>
        r.stdout + r.stderr;
      // it starts in the secret place
      await ok(
        dir,
        "move",
        "hollis",
        "--to",
        "cave",
        "--force",
        "--reason",
        "fiat",
        "--gm-reply",
      );
      const stuck = await bardoIn(
        dir,
        "move",
        "hollis",
        "--to",
        "square",
        "--json",
      );
      expect((stuck.json?.error as { code?: string } | undefined)?.code).toBe(
        "NO_EXIT",
      );
      expect(secret(stuck)).not.toContain("Sunken Vault");
      expect(secret(stuck)).not.toContain("cave");
      const stuckGm = await bardoIn(
        dir,
        "move",
        "hollis",
        "--to",
        "square",
        "--gm-reply",
      );
      expect(secret(stuckGm)).toContain("The Sunken Vault");
      // it passes through the secret place
      await ok(
        dir,
        "move",
        "hollis",
        "--to",
        "lantern-inn",
        "--force",
        "--reason",
        "fiat",
        "--gm-reply",
      );
      const leg = await bardoIn(
        dir,
        "travel",
        "hollis",
        "--to",
        "cove",
        "--json",
      );
      expect((leg.json?.error as { code?: string } | undefined)?.code).toBe(
        "LEG_TIME_UNKNOWN",
      );
      expect(secret(leg)).not.toContain("Sunken Vault");
      expect(secret(leg)).not.toContain("cave");
      const legGm = await bardoIn(
        dir,
        "travel",
        "hollis",
        "--to",
        "cove",
        "--gm-reply",
      );
      expect(secret(legGm)).toContain("The Sunken Vault");
      // an untimed exit out of the secret place: the move goes, with no warning that names it
      await ok(
        dir,
        "move",
        "hollis",
        "--to",
        "cave",
        "--force",
        "--reason",
        "fiat",
        "--gm-reply",
      );
      const went = await ok(dir, "move", "hollis", "--to", "cove", "--json");
      expect(secret(went)).not.toContain("Sunken Vault");
      expect(secret(went)).not.toContain("cave");
      expect(secret(went)).not.toContain("LEG_TIME_UNKNOWN");
    },
    60_000 * SLOW,
  );
});
