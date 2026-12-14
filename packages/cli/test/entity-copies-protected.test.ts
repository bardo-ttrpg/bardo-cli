// A GM-only copy of an id that hides names and secrets (shown_as, an alias, a secret value): a
// party view reads past it as past a campaign without it, keeps the party's own entity, and
// hides what the copy hides (docs/perception.md). Whole outputs, text and --json, are compared
// with the campaign without the copy, but for the two values the copy hides: its secret value
// reads [hidden], and its name and alias read as its shown_as, in the text a party record wrote.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoBin, bardoIn, cleanup, copyExample } from "./helpers.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});

const put = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};

const NAME = "Hollis Copyname";
const ALIAS = "Holly Copy";
const SHOWN = "the CopyShown";
const SECRET = "the vault key";
const BODY = "CopyBody.";

/** A campaign with party records that name the copy, made before the copy is there. */
const campaign = () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  for (const args of [
    ["record", `${NAME} smiled and ${ALIAS} waved at ${SECRET} by the door.`],
    ["record", "A note only the game master reads.", "--gm"],
    ["time", "advance", "2h"],
  ])
    expect(bardoBin(dir, args).code, args.join(" ")).toBe(0);
  return dir;
};

const copyText = (kind: "npc" | "faction", broken: boolean) =>
  [
    "---",
    `bardo: ${kind}`,
    "id: hollis",
    `name: "${NAME}"`,
    `shown_as: "${SHOWN}"`,
    `aliases: ["${ALIAS}"]`,
    ...(kind === "npc" ? ["at: lantern-inn"] : []),
    "secret:",
    `  owes: "${SECRET}"`,
    ...(broken ? ["facts: [broken"] : []),
    "---",
    "",
    BODY,
    "",
  ].join("\n");

const VIEWS: readonly string[][] = [
  ["scene"],
  ["scene", "--as", "wren"],
  ["brief"],
  ["history"],
  ["search", "waved"],
  ["search", "innkeeper"],
  ["time"],
  ["map"],
  ["check"],
];

const once = async (dir: string, args: readonly string[]) => {
  const plain = await bardoIn(dir, ...args);
  const json = await bardoIn(dir, "--json", ...args);
  // the brief's word count is of its scrubbed text
  const stamp = (t: string) =>
    t
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "T")
      .replace(/"briefWords":\d+/, '"briefWords":0');
  return {
    code: [plain.code, json.code],
    text: stamp(plain.stdout + plain.stderr),
    json: stamp(json.stdout + json.stderr),
  };
};

/** What the twin's output reads once the copy hides its values (the accepted rule). */
const scrubbed = (t: string) =>
  t
    .replaceAll(SECRET, "[hidden]")
    .replaceAll(NAME, SHOWN)
    .replaceAll(ALIAS, SHOWN);

describe("a GM-only copy that hides a name and a secret", () => {
  const plain = campaign();
  for (const folder of ["npcs", "factions"] as const)
    for (const name of ["hollis-copy.md", "hollis.md"] as const) {
      if (folder === "npcs" && name === "hollis.md") continue;
      for (const broken of [false, true])
        describe(`${folder}/${name} ${broken ? "broken" : "readable"}`, () => {
          const dir = campaign();
          put(
            dir,
            `${folder}/${name}`,
            copyText(folder === "npcs" ? "npc" : "faction", broken),
          );
          it("search of the party's own name still finds the party's entity", async () => {
            for (const flags of [[], ["--json"]]) {
              const r = await bardoIn(dir, ...flags, "search", "hollis");
              expect(r.stdout).toContain("Hollis");
              expect(r.stdout).toContain("innkeeper");
              expect(r.stdout).not.toContain("Copyname");
            }
          });
          it("search of what the copy hides finds nothing", async () => {
            for (const q of ["vault", "copyname", "copyshown"])
              for (const flags of [[], ["--json"]]) {
                const r = await bardoIn(dir, ...flags, "search", q);
                expect(r.stdout + r.stderr, q).not.toContain(BODY);
                expect(r.stdout + r.stderr, q).not.toContain(SECRET);
                expect(r.stdout + r.stderr, q).not.toContain("Copyname");
              }
          });
          for (const args of VIEWS)
            it(args.join(" "), async () => {
              const twin = await once(plain, args);
              const got = await once(dir, args);
              expect(got.code).toEqual(twin.code);
              expect(got.text).toBe(scrubbed(twin.text));
              expect(got.json).toBe(scrubbed(twin.json));
              for (const out of [got.text, got.json])
                for (const hidden of [SECRET, BODY, "Copyname", ALIAS])
                  expect(out).not.toContain(hidden);
            });
        });
    }
});
