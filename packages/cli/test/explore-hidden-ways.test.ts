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
      ).toBe("No place has the id “…” (--to).");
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
    "past the destination, every refusal of a move, journey or route to a secret place the party has not found reads exactly as an id nothing has (issue #117)",
    async () => {
      const dir = await campaign();
      await ok(
        dir,
        "add",
        "place",
        "The Sunken Vault",
        "--gm",
        "--id",
        "vault",
      );
      await ok(dir, "add", "place", "Far Cove", "--id", "cove");
      await ok(dir, "exit", "ford", "cove", "--minutes", "5");
      const gm = ["--force", "--reason", "fiat", "--gm-reply"];
      const asNoPlace = async (gmCode: string, ...args: string[]) => {
        const to = args.indexOf("--to") + 1;
        const none = args.map((a, i) => (i === to ? "nowhere" : a));
        for (const json of [[], ["--json"]]) {
          const real = await bardoIn(dir, ...args, ...json);
          const no = await bardoIn(dir, ...none, ...json);
          expect(
            { code: real.code, out: real.stdout + real.stderr },
            args.join(" "),
          ).toEqual({
            code: no.code,
            out: (no.stdout + no.stderr).replaceAll("nowhere", "vault"),
          });
        }
        expect(await code(dir, ...args, "--gm-reply"), args.join(" ")).toBe(
          gmCode,
        );
      };
      // no exit, no route, a travel mode the campaign lacks
      await asNoPlace("NO_EXIT", "move", "hollis", "--to", "vault");
      await asNoPlace("NO_ROUTE", "travel", "hollis", "--to", "vault");
      await asNoPlace(
        "BAD_INPUT",
        "travel",
        "hooded-pilgrim",
        "--to",
        "vault",
        "--by",
        "jet",
      );
      // the movers apart
      await ok(dir, "move", "hollis", "--to", "cove", ...gm);
      await asNoPlace(
        "NOT_TOGETHER",
        "travel",
        "hollis",
        "hooded-pilgrim",
        "--to",
        "vault",
      );
      // already there, by an exit or by fiat
      await ok(dir, "move", "hooded-pilgrim", "--to", "vault", ...gm);
      await asNoPlace(
        "ALREADY_THERE",
        "move",
        "hooded-pilgrim",
        "--to",
        "vault",
      );
      await asNoPlace(
        "ALREADY_THERE",
        "travel",
        "hooded-pilgrim",
        "--to",
        "vault",
      );
      await asNoPlace(
        "ALREADY_THERE",
        "move",
        "hooded-pilgrim",
        "--to",
        "vault",
        "--force",
        "--reason",
        "fiat",
      );
      // an untimed last leg, from a place the party knows into the secret one
      await ok(dir, "exit", "cove", "vault", "--gm");
      await ok(dir, "move", "hollis", "--to", "ford", ...gm);
      await asNoPlace("LEG_TIME_UNKNOWN", "travel", "hollis", "--to", "vault");
      // a real exit takes the NPC there: the party's reply is its line alone, with no warning
      await ok(dir, "move", "hollis", "--to", "cove");
      const went = await ok(dir, "move", "hollis", "--to", "vault", "--json");
      expect(went.json?.data).toMatchObject({ seen: false });
      expect(went.json?.warnings).toEqual([]);
      expect(went.stdout).not.toMatch(/vault/i);
    },
    60_000 * SLOW,
  );

  it(
    "a refusal of NPCs alone about the way names only what the GM typed in the party's reply; a party mover's stays whole (issue #117)",
    async () => {
      const dir = await campaign();
      await ok(dir, "add", "place", "Far Cove", "--id", "cove");
      await ok(dir, "add", "place", "Lonely Isle", "--id", "isle");
      await ok(dir, "exit", "cove", "ford");
      await ok(
        dir,
        "move",
        "hollis",
        "--to",
        "cove",
        "--force",
        "--reason",
        "fiat",
        "--gm-reply",
      );
      const hint = "--gm-reply gives the whole reply.";
      const refused = async (
        args: string[],
        error: { code: string; message: string },
        gmSays: string,
      ) => {
        const r = await bardoIn(dir, ...args, "--json");
        expect(r.json?.error, args.join(" ")).toEqual({ ...error, hint });
        const text = await bardoIn(dir, ...args);
        expect(text.stdout + text.stderr).not.toMatch(/places\/|Exits/);
        const whole = await bardoIn(dir, ...args, "--gm-reply");
        expect(whole.stdout + whole.stderr, args.join(" ")).toContain(gmSays);
      };
      await refused(
        ["move", "hollis", "--to", "old-mill"],
        {
          code: "NO_EXIT",
          message:
            "Hollis cannot go to The Old Mill: no exit leads straight there.",
        },
        "from Far Cove",
      );
      await refused(
        ["travel", "hollis", "--to", "isle"],
        {
          code: "NO_ROUTE",
          message:
            "Hollis cannot go to Lonely Isle: no route of exits leads there.",
        },
        "from Far Cove",
      );
      await refused(
        ["travel", "hollis", "--to", "old-mill"],
        {
          code: "LEG_TIME_UNKNOWN",
          message:
            "Hollis cannot go to The Old Mill: a leg of the way there has no time.",
        },
        "places/cove.md",
      );
      // no exit leads from a place to itself: "already there" would tell where Hollis is (#122)
      await refused(
        ["move", "hollis", "--to", "cove"],
        {
          code: "NO_EXIT",
          message:
            "Hollis cannot go to Far Cove: no exit leads straight there.",
        },
        "Hollis is already at Far Cove.",
      );
      await refused(
        ["travel", "hollis", "hooded-pilgrim", "--to", "old-mill"],
        {
          code: "NOT_TOGETHER",
          message:
            "Hollis and a hooded pilgrim cannot go to The Old Mill: they start at different places.",
        },
        "The travellers start at different places.",
      );
      // a refusal about one of several NPCs names that one alone; one about an NPC the party sees
      // (the pilgrim, at the inn) comes first, whatever the order typed (#122)
      for (const [ids, to, error] of [
        [
          ["hooded-pilgrim", "hollis"],
          "square",
          {
            code: "NO_EXIT",
            message:
              "Hollis cannot go to Millbrook Square: no exit leads straight there.",
          },
        ],
        [
          ["hollis", "hooded-pilgrim"],
          "cove",
          {
            code: "NO_EXIT",
            message:
              "A hooded pilgrim cannot go to Far Cove: no exit leads straight there.",
          },
        ],
        [
          ["hooded-pilgrim", "hollis"],
          "cove",
          {
            code: "NO_EXIT",
            message:
              "A hooded pilgrim cannot go to Far Cove: no exit leads straight there.",
          },
        ],
      ] as const)
        expect(
          (await bardoIn(dir, "move", ...ids, "--to", to, "--json")).json
            ?.error,
          ids.join(" "),
        ).toEqual({ ...error, hint });
      // an untimed exit: the move goes, and only the GM's reply warns of it
      const went = await ok(dir, "move", "hollis", "--to", "ford", "--json");
      expect(went.json?.data).toMatchObject({ seen: false });
      expect(went.json?.warnings).toEqual([]);
      await ok(
        dir,
        "move",
        "hollis",
        "--to",
        "cove",
        "--force",
        "--reason",
        "fiat",
        "--gm-reply",
      );
      const gmWent = await ok(
        dir,
        "move",
        "hollis",
        "--to",
        "ford",
        "--gm-reply",
        "--json",
      );
      expect(gmWent.json?.warnings).toEqual([
        expect.objectContaining({
          code: "LEG_TIME_UNKNOWN",
          path: "places/cove.md",
        }),
      ]);
      // a party character among the movers: the reply names what the party's view knows
      const wren = await bardoIn(
        dir,
        "move",
        "wren",
        "--to",
        "old-mill",
        "--json",
      );
      expect(wren.json?.error).toEqual({
        code: "NO_EXIT",
        message:
          "Wren cannot go straight to The Old Mill from The Lantern Inn.",
        hint: "Exits: Millbrook Square [square] (4 min). Use bardo travel for a longer route, or move --force --reason for story fiat.",
      });
      await ok(
        dir,
        "move",
        "wren",
        "--to",
        "cove",
        "--force",
        "--reason",
        "fiat",
      );
      const wrenWent = await ok(dir, "move", "wren", "--to", "ford", "--json");
      expect(wrenWent.json?.warnings).toEqual([
        expect.objectContaining({
          code: "LEG_TIME_UNKNOWN",
          path: "places/cove.md",
        }),
      ]);
    },
    60_000 * SLOW,
  );

  it(
    "an NPC in or through a secret place the party has not found: no reply names it, whoever moves with it; a party character there names it (issue #117)",
    async () => {
      const dir = await campaign();
      await ok(dir, "add", "place", "The Den", "--gm", "--id", "den");
      await ok(dir, "add", "place", "Far Cove", "--id", "cove");
      await ok(dir, "add", "place", "Far Shore", "--id", "shore");
      await ok(dir, "exit", "ford", "den", "--gm");
      await ok(dir, "exit", "den", "shore");
      await ok(dir, "exit", "cove", "shore", "--minutes", "5");
      await ok(dir, "exit", "cove", "ford", "--minutes", "5");
      const gm = ["--force", "--reason", "fiat", "--gm-reply"];
      const said = (r: { stdout: string; stderr: string }) =>
        r.stdout + r.stderr;
      const den = /\bden\b|The Den/i;
      // an NPC's journey by an untimed hidden way: no leg, place or file is named
      await ok(dir, "move", "hooded-pilgrim", "--to", "ford", ...gm);
      for (const json of [[], ["--json"]]) {
        const leg = await bardoIn(
          dir,
          "travel",
          "hooded-pilgrim",
          "--to",
          "shore",
          ...json,
        );
        expect(said(leg)).toContain("LEG_TIME_UNKNOWN");
        expect(said(leg)).not.toMatch(den);
        expect(said(leg)).not.toMatch(/Millbrook Ford|ford\.md/);
      }
      expect(
        said(
          await bardoIn(
            dir,
            "travel",
            "hooded-pilgrim",
            "--to",
            "shore",
            "--gm-reply",
          ),
        ),
      ).toContain("The leg from Millbrook Ford to The Den has no time.");
      // an NPC that starts in the secret place, moving with a party character
      await ok(
        dir,
        "move",
        "wren",
        "--to",
        "cove",
        "--force",
        "--reason",
        "fiat",
      );
      await ok(dir, "move", "hollis", "--to", "den", ...gm);
      for (const json of [[], ["--json"]]) {
        const stuck = await bardoIn(
          dir,
          "move",
          "wren",
          "hollis",
          "--to",
          "ford",
          ...json,
        );
        expect(said(stuck)).toContain("NO_EXIT");
        expect(said(stuck)).not.toMatch(den);
      }
      // the refusal is about Hollis alone: Wren has an exit
      expect(
        (await bardoIn(dir, "move", "wren", "hollis", "--to", "ford", "--json"))
          .json?.error,
      ).toEqual({
        code: "NO_EXIT",
        message:
          "Hollis cannot go to Millbrook Ford: no exit leads straight there.",
        hint: "--gm-reply gives the whole reply.",
      });
      expect(
        said(
          await bardoIn(
            dir,
            "move",
            "wren",
            "hollis",
            "--to",
            "ford",
            "--gm-reply",
          ),
        ),
      ).toContain("Hollis cannot go straight to Millbrook Ford from The Den.");
      const went = await ok(
        dir,
        "move",
        "wren",
        "hollis",
        "--to",
        "shore",
        "--json",
      );
      expect(said(went)).not.toMatch(den);
      expect(went.json?.warnings).toEqual([]);
      // a party character standing in the secret place: already there, in every command
      await ok(
        dir,
        "move",
        "wren",
        "--to",
        "den",
        "--force",
        "--reason",
        "fiat",
      );
      for (const c of ["move", "travel", "route"])
        expect(await code(dir, c, "wren", "--to", "den"), c).toBe(
          "ALREADY_THERE",
        );
      // the GM's reply is as before: the party character has not discovered it
      for (const c of [
        ["move", "--gm-reply"],
        ["travel", "--gm-reply"],
        ["route", "--gm"],
      ])
        expect(
          (
            await bardoIn(
              dir,
              c[0] ?? "",
              "wren",
              "--to",
              "den",
              c[1] ?? "",
              "--json",
            )
          ).json?.error,
          c.join(" "),
        ).toEqual({
          code: "HIDDEN_WAY",
          message:
            "The Den is a secret place a party character on the move has not discovered.",
          hint: "bardo discover den --by <character> after a check, bardo tell, or move --force --reason for story fiat.",
        });
      // and it counts as the party knowing the place: another is told who has not found it
      const tamsin = await bardoIn(
        dir,
        "move",
        "tamsin",
        "--to",
        "den",
        "--json",
      );
      expect(tamsin.json?.error).toMatchObject({
        code: "HIDDEN_WAY",
        message: "Tamsin has not discovered The Den, a secret place.",
      });
      // once found, the party's replies name it where they speak of a party character's way
      await ok(dir, "discover", "den", "--by", "wren");
      const named = await bardoIn(
        dir,
        "move",
        "wren",
        "--to",
        "ford",
        "--json",
      );
      expect(named.json?.error).toMatchObject({
        code: "NO_EXIT",
        message: "Wren cannot go straight to Millbrook Ford from The Den.",
      });
      const out = await ok(dir, "move", "wren", "--to", "shore", "--json");
      expect(out.json?.warnings).toEqual([
        expect.objectContaining({
          code: "LEG_TIME_UNKNOWN",
          path: "places/den.md",
        }),
      ]);
    },
    60_000 * SLOW,
  );

  it(
    "a move with a party character tells nothing of where an NPC the party does not see is; one standing with the party keeps the whole refusal (issue #122)",
    async () => {
      const dir = await campaign();
      await ok(dir, "add", "place", "Far Cove", "--id", "cove");
      const gm = ["--force", "--reason", "fiat", "--gm-reply"];
      const hint = "--gm-reply gives the whole reply.";
      const said = (r: { stdout: string; stderr: string }) =>
        r.stdout + r.stderr;
      /** The party's reply, text and --json; the GM's, whole, exactly as before. */
      const replies = async (
        args: string[],
        party: { code: string; message: string; hint: string | null },
        gmText: string,
        gmError: { code: string; message: string; hint: string | null },
      ) => {
        const r = await bardoIn(dir, ...args, "--json");
        expect(r.json?.error, args.join(" ")).toEqual(party);
        expect(said(await bardoIn(dir, ...args)), args.join(" ")).toBe(
          `error ${party.code}: ${party.message}\nhint: ${party.hint}\n`,
        );
        expect(said(await bardoIn(dir, ...args, "--gm-reply"))).toBe(gmText);
        expect(
          (await bardoIn(dir, ...args, "--gm-reply", "--json")).json?.error,
        ).toEqual(gmError);
      };
      // 1. Hollis at the ford, which has no exit to the square
      await ok(dir, "move", "hollis", "--to", "ford", ...gm);
      const ford = {
        code: "NO_EXIT",
        message:
          "Hollis cannot go straight to Millbrook Square from Millbrook Ford.",
        hint: "Exits: The Old Mill [old-mill] (20 min). Use bardo travel for a longer route, or move --force --reason for story fiat.",
      };
      await replies(
        ["move", "wren", "hollis", "--to", "square"],
        {
          code: "NO_EXIT",
          message:
            "Hollis cannot go to Millbrook Square: no exit leads straight there.",
          hint,
        },
        `error NO_EXIT: ${ford.message}\nhint: ${ford.hint}\n`,
        ford,
      );
      // a hidden way from where Hollis stands, which the party knows and Wren has not found
      await ok(dir, "exit", "ford", "square", "--minutes", "9", "--gm");
      await ok(dir, "move", "tamsin", "--to", "ford", ...gm);
      await ok(dir, "discover", "ford:square", "--by", "tamsin");
      await ok(dir, "move", "tamsin", "--to", "lantern-inn", ...gm);
      const hidden = {
        code: "HIDDEN_WAY",
        message:
          "The way from Millbrook Ford to Millbrook Square is hidden, and a party character on the move has not discovered it.",
        hint: "bardo discover square --by <character> after a check, bardo tell, or move --force --reason for story fiat.",
      };
      await replies(
        ["move", "wren", "hollis", "--to", "square"],
        {
          code: "NO_EXIT",
          message:
            "Hollis cannot go to Millbrook Square: no exit leads straight there.",
          hint,
        },
        `error HIDDEN_WAY: ${hidden.message}\nhint: ${hidden.hint}\n`,
        hidden,
      );
      await ok(dir, "exit", "ford", "square", "--remove", "--gm");
      // 2. Hollis already at the cove reads as Hollis anywhere else with no exit to it (Wren has one)
      await ok(dir, "exit", "lantern-inn", "cove", "--minutes", "3");
      await ok(dir, "move", "hollis", "--to", "cove", ...gm);
      const there = {
        code: "ALREADY_THERE",
        message: "Hollis is already at Far Cove.",
        hint: null,
      };
      const noExit = {
        code: "NO_EXIT",
        message: "Hollis cannot go to Far Cove: no exit leads straight there.",
        hint,
      };
      await replies(
        ["move", "hollis", "wren", "--to", "cove"],
        noExit,
        `error ALREADY_THERE: ${there.message}\n`,
        there,
      );
      const atCove = [];
      for (const json of [[], ["--json"]])
        atCove.push(
          said(
            await bardoIn(
              dir,
              "move",
              "hollis",
              "wren",
              "--to",
              "cove",
              ...json,
            ),
          ),
        );
      await ok(dir, "move", "hollis", "--to", "ford", ...gm);
      const atFord = [];
      for (const json of [[], ["--json"]])
        atFord.push(
          said(
            await bardoIn(
              dir,
              "move",
              "hollis",
              "wren",
              "--to",
              "cove",
              ...json,
            ),
          ),
        );
      expect(atCove).toEqual(atFord);
      // forced, nothing else refuses it: the refusal names only what was typed
      await ok(dir, "move", "hollis", "--to", "cove", ...gm);
      expect(
        (
          await bardoIn(
            dir,
            ...["move", "hollis", "wren", "--to", "cove"],
            ...["--force", "--reason", "fiat", "--json"],
          )
        ).json?.error,
      ).toEqual({
        code: "ALREADY_THERE",
        message: "Hollis cannot go to Far Cove: already there.",
        hint,
      });
      // 3. an untimed exit from where Hollis stands: no warning in the party's reply
      await ok(dir, "exit", "lantern-inn", "ford", "--minutes", "2");
      await ok(dir, "exit", "cove", "ford");
      const went = await ok(
        dir,
        ...["move", "wren", "hollis", "--to", "ford", "--json"],
      );
      expect(went.json?.warnings).toEqual([]);
      expect(said(went)).not.toMatch(/Cove|cove/);
      await ok(dir, "undo");
      const warning = {
        path: "places/cove.md",
        code: "LEG_TIME_UNKNOWN",
        message:
          "The exit from Far Cove to Millbrook Ford has no time, so the clock did not move for it. Set its minutes (place-id: minutes) in places/cove.md.",
      };
      const gmWent = await ok(
        dir,
        ...["move", "wren", "hollis", "--to", "ford", "--gm-reply", "--json"],
      );
      expect(gmWent.json?.warnings).toEqual([warning]);
      await ok(dir, "undo");
      // a party character standing with Hollis: the party sees him, and its reply is whole
      await ok(dir, "move", "tamsin", "--to", "cove", ...gm);
      const seen = await ok(
        dir,
        ...["move", "wren", "hollis", "--to", "ford", "--json"],
      );
      expect(seen.json?.warnings).toEqual([warning]);
      await ok(dir, "undo");
      expect(
        (await bardoIn(dir, "move", "hollis", "wren", "--to", "cove", "--json"))
          .json?.error,
      ).toEqual(there);
      await ok(dir, "move", "hollis", "--to", "ford", ...gm);
      await ok(dir, "move", "tamsin", "--to", "ford", ...gm);
      expect(
        (
          await bardoIn(
            dir,
            "move",
            "wren",
            "hollis",
            "--to",
            "square",
            "--json",
          )
        ).json?.error,
      ).toEqual(ford);
    },
    120_000 * SLOW,
  );

  it(
    "an NPC the party does not see, already at the place typed, reads as one with no exit (move) or route (travel) there; a refusal starts with a capital (issue #122)",
    async () => {
      const dir = await campaign();
      await ok(dir, "add", "place", "Lonely Isle", "--id", "isle");
      const gm = ["--force", "--reason", "fiat", "--gm-reply"];
      const hint = "--gm-reply gives the whole reply.";
      const said = (r: { stdout: string; stderr: string }) =>
        r.stdout + r.stderr;
      const both = async (...args: string[]) => [
        said(await bardoIn(dir, ...args)),
        said(await bardoIn(dir, ...args, "--json")),
      ];
      await ok(dir, "move", "hollis", "--to", "ford", ...gm);
      const there: Record<string, string[]> = {};
      // (a player view's route plans only the party's journeys: core's move.test.ts covers it)
      for (const c of ["move", "travel"])
        there[c] = await both(c, "hollis", "--to", "ford");
      expect(JSON.parse(there.move?.[1] ?? "").error).toEqual({
        code: "NO_EXIT",
        message:
          "Hollis cannot go to Millbrook Ford: no exit leads straight there.",
        hint,
      });
      expect(JSON.parse(there.travel?.[1] ?? "").error).toEqual({
        code: "NO_ROUTE",
        message:
          "Hollis cannot go to Millbrook Ford: no route of exits leads there.",
        hint,
      });
      // the GM's reply is as before
      for (const c of ["move", "travel"])
        expect(
          said(await bardoIn(dir, c, "hollis", "--to", "ford", "--gm-reply")),
          c,
        ).toBe(
          c === "move"
            ? "error ALREADY_THERE: Hollis is already at Millbrook Ford.\n"
            : "error ALREADY_THERE: They are already at Millbrook Ford.\n",
        );
      // the same reply as from a place with no exit there (move), or no route (travel)
      await ok(dir, "move", "hollis", "--to", "square", ...gm);
      expect(await both("move", "hollis", "--to", "ford")).toEqual(there.move);
      await ok(dir, "move", "hollis", "--to", "isle", ...gm);
      expect(await both("travel", "hollis", "--to", "ford")).toEqual(
        there.travel,
      );
      // an NPC standing with the party is seen there: already there, with a capital
      expect(
        (
          await bardoIn(
            dir,
            ...["move", "hooded-pilgrim", "--to", "lantern-inn", "--json"],
          )
        ).json?.error,
      ).toEqual({
        code: "ALREADY_THERE",
        message:
          "A hooded pilgrim cannot go to The Lantern Inn: already there.",
        hint,
      });
      expect(
        (
          await bardoIn(
            dir,
            ...["travel", "hooded-pilgrim", "hollis", "--to", "old-mill"],
            "--json",
          )
        ).json?.error,
      ).toEqual({
        code: "NOT_TOGETHER",
        message:
          "A hooded pilgrim and Hollis cannot go to The Old Mill: they start at different places.",
        hint,
      });
      // with a party character, the whole refusal, a shown-as name first with a capital too
      expect(
        (
          await bardoIn(
            dir,
            ...["move", "hooded-pilgrim", "wren", "--to", "old-mill", "--json"],
          )
        ).json?.error,
      ).toEqual({
        code: "NO_EXIT",
        message:
          "A hooded pilgrim cannot go straight to The Old Mill from The Lantern Inn.",
        hint: "Exits: Millbrook Square [square] (4 min). Use bardo travel for a longer route, or move --force --reason for story fiat.",
      });
      expect(
        said(
          await bardoIn(
            dir,
            ...["move", "hooded-pilgrim", "wren", "--to", "old-mill"],
            "--gm-reply",
          ),
        ),
      ).toBe(
        "error NO_EXIT: Sister Ide cannot go straight to The Old Mill from The Lantern Inn.\nhint: Exits: Millbrook Square [square] (4 min). Use bardo travel for a longer route, or move --force --reason for story fiat.\n",
      );
    },
    60_000 * SLOW,
  );

  it(
    "the party's line of a move with an NPC names only where its own characters set out from; the GM's names every start (issue #121)",
    async () => {
      const dir = await campaign();
      await ok(dir, "add", "place", "The Den", "--gm", "--id", "den");
      await ok(dir, "add", "place", "Far Cove", "--id", "cove");
      await ok(dir, "add", "place", "Far Shore", "--id", "shore");
      await ok(dir, "exit", "den", "shore", "--minutes", "4");
      await ok(dir, "exit", "ford", "shore", "--minutes", "4");
      await ok(dir, "exit", "cove", "shore", "--minutes", "4");
      const gm = ["--force", "--reason", "fiat", "--gm-reply"];
      await ok(dir, "move", "wren", "--to", "cove", "--force", "--reason", "x");
      await ok(dir, "move", "hollis", "--to", "den", ...gm);
      const went = await ok(dir, "move", "wren", "hollis", "--to", "shore");
      expect(went.stdout).not.toMatch(/Den|\bden\b/);
      const party =
        "Wren, Hollis moved from Far Cove and elsewhere to Far Shore (4m)";
      const gmLine =
        "Wren, Hollis moved from Far Cove and The Den to Far Shore (4m)";
      for (const v of [
        ["history"],
        ["history", "--json"],
        ["history", "--as", "wren"],
        ["brief", "--long"],
        ["search", "shore"],
        ["session", "draft"],
      ]) {
        const out = (await ok(dir, ...v)).stdout;
        expect(out, v.join(" ")).toContain(party);
        expect(out, v.join(" ")).not.toMatch(/Den\b|"den"/);
      }
      expect((await ok(dir, "search", "den")).stdout).not.toContain("Wren");
      for (const v of [
        ["history", "--gm"],
        ["session", "draft", "--gm"],
      ])
        expect((await ok(dir, ...v)).stdout, v.join(" ")).toContain(gmLine);
      // the sight log stores the party's line, and the GM's summary is whole
      const last = JSON.parse(
        readFileSync(join(dir, ".bardo/events.jsonl"), "utf8")
          .trim()
          .split("\n")
          .at(-1) ?? "",
      );
      expect(last.summary).toBe(gmLine);
      expect(JSON.stringify(last.sights)).not.toMatch(/Den\b|"den"/);
      expect(last.sights.by[":party"].line).toBe(party);
      // undo's reply reads the line as the party read it
      const undone = await ok(dir, "undo");
      expect(undone.stdout).toContain(`move: ${party}`);
      expect(undone.stdout).not.toMatch(/Den\b/);
      expect((await ok(dir, "history", "--gm")).stdout).toContain(
        `Undid event ${last.seq}: ${gmLine}`,
      );
      // an NPC far off at an ordinary place: the party saw it arrive, not set out
      await ok(dir, "move", "hollis", "--to", "ford", ...gm);
      await ok(dir, "move", "wren", "hollis", "--to", "shore");
      const far = (await ok(dir, "history", "-n", "1")).stdout;
      expect(far).toContain(party);
      expect((await ok(dir, "history", "-n", "1", "--gm")).stdout).toContain(
        "Wren, Hollis moved from Far Cove and Millbrook Ford to Far Shore (4m)",
      );
      // an NPC that sets out with a party character: the party's line is the whole one
      await ok(
        dir,
        "move",
        "wren",
        "hollis",
        "--to",
        "cove",
        "--force",
        "--reason",
        "x",
      );
      await ok(dir, "move", "hollis", "wren", "--to", "shore");
      expect((await ok(dir, "history", "-n", "1")).stdout).toContain(
        "Hollis, Wren moved from Far Cove to Far Shore (4m)",
      );
    },
    60_000 * SLOW,
  );

  it(
    "twins that differ only in the secret place an NPC sets out from with a party character read alike in every party view (issue #121)",
    async () => {
      const twin = async (start: string) => {
        const dir = await campaign();
        await ok(dir, "add", "place", "Far Shore", "--id", "shore");
        for (const [name, id] of [
          ["The Den", "den"],
          ["The Sunken Vault", "vault"],
        ] as const) {
          await ok(dir, "add", "place", name, "--gm", "--id", id);
          await ok(dir, "exit", id, "shore", "--minutes", "4");
        }
        await ok(dir, "add", "place", "Far Cove", "--id", "cove");
        await ok(dir, "exit", "cove", "shore", "--minutes", "4");
        await ok(
          dir,
          "move",
          "wren",
          "--to",
          "cove",
          "--force",
          "--reason",
          "x",
        );
        await ok(
          dir,
          "move",
          "hollis",
          "--to",
          start,
          "--force",
          "--reason",
          "x",
          "--gm-reply",
        );
        await ok(dir, "condition", "wren", "add", "winded", "--for", "2m");
        await ok(dir, "move", "wren", "hollis", "--to", "shore");
        return dir;
      };
      const [a, b] = [await twin("den"), await twin("vault")];
      expect((await ok(a, "history", "-n", "1")).stdout).toContain(
        "Wren, Hollis moved from Far Cove and elsewhere to Far Shore (4m); Wren is no longer winded",
      );
      expect(await views(b)).toEqual(await views(a));
      const undo = async (dir: string) =>
        (await ok(dir, "undo")).stdout.replace(/event \d+/, "event N");
      expect(await undo(b)).toEqual(await undo(a));
      // the GM's views tell them apart
      expect((await ok(a, "history", "--gm")).stdout).toContain("The Den");
      expect((await ok(b, "history", "--gm")).stdout).toContain(
        "The Sunken Vault",
      );
    },
    240_000 * SLOW,
  );

  it(
    "the party's reply gives a refusal about a mover it sees before one about an NPC it does not, whatever the order typed (issue #122)",
    async () => {
      const dir = await campaign();
      await ok(dir, "add", "place", "Far Cove", "--id", "cove");
      const gm = ["--force", "--reason", "fiat", "--gm-reply"];
      const said = (r: { stdout: string; stderr: string }) =>
        r.stdout + r.stderr;
      const args = ["move", "hollis", "wren", "--to", "old-mill"];
      const replies = async () => [
        said(await bardoIn(dir, ...args)),
        said(await bardoIn(dir, ...args, "--json")),
      ];
      const wren = {
        code: "NO_EXIT",
        message:
          "Wren cannot go straight to The Old Mill from The Lantern Inn.",
        hint: "Exits: Millbrook Square [square] (4 min). Use bardo travel for a longer route, or move --force --reason for story fiat.",
      };
      // Hollis at the ford has a straight exit to the mill: Wren refuses
      await ok(dir, "move", "hollis", "--to", "ford", ...gm);
      const fromFord = await replies();
      expect(JSON.parse(fromFord[1] ?? "").error).toEqual(wren);
      // at the cove he has none, typed first: the party's reply is still Wren's
      await ok(dir, "move", "hollis", "--to", "cove", ...gm);
      expect(await replies()).toEqual(fromFord);
      // the GM's reply keeps the order typed
      expect(said(await bardoIn(dir, ...args, "--gm-reply"))).toBe(
        "error NO_EXIT: Hollis cannot go straight to The Old Mill from Far Cove.\nhint: Exits: none. Use bardo travel for a longer route, or move --force --reason for story fiat.\n",
      );
      expect(
        (
          await bardoIn(
            dir,
            "move",
            "wren",
            "hollis",
            "--to",
            "old-mill",
            "--gm-reply",
            "--json",
          )
        ).json?.error,
      ).toEqual(wren);
      // an unseen NPC's refusal still comes when no mover the party sees refuses
      expect(
        (
          await bardoIn(
            dir,
            "move",
            "hollis",
            "wren",
            "--to",
            "square",
            "--json",
          )
        ).json?.error,
      ).toEqual({
        code: "NO_EXIT",
        message:
          "Hollis cannot go to Millbrook Square: no exit leads straight there.",
        hint: "--gm-reply gives the whole reply.",
      });
    },
    60_000 * SLOW,
  );
});
