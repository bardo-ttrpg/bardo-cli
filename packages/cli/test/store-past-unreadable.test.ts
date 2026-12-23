// The store's read-past rule for an entity file that cannot be read (a party view skips one the
// party may not see), in-process: Stryker mutates in-process code only, so the child-process tests
// of party-views-hidden-files do not count for storeRead.ts.
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { plan, refuse } from "@bardo/core";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, FileSystem, Layer, Path } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, type PastTest } from "../src/store.ts";
import { cleanup, copyExample } from "./helpers.ts";

const run = <A, E>(e: Effect.Effect<A, E, unknown>) =>
  Effect.runPromise(
    e.pipe(Effect.provide(NodeServices.layer)) as Effect.Effect<A, E, never>,
  );
const failed = async <A, E>(e: Effect.Effect<A, E, unknown>) => {
  const r = await run(Effect.result(e));
  if (r._tag === "Success") throw new Error("expected a failure");
  return r.failure;
};

let dir = "";
beforeEach(() => {
  dir = copyExample();
});
afterEach(() => cleanup(dir));

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
};
const file = (kind: string, id: string, extra = "") =>
  `---\nbardo: ${kind}\nid: ${id}\nname: "Name of ${id}"\n${extra}---\n\nText.\n`;
/** An npc file that cannot be parsed (a flow list that never closes) whose header reads strictly. */
const broken = (id: string, extra = "") =>
  file("npc", id, `at: [old-mill\n${extra}`);
const STRANGER = "npcs/stranger.md";

const yes: PastTest = () => true;
const opened = async (past: PastTest | null) => {
  const store = await run(openStore(dir));
  if (past !== null) store.pastUnreadableBy(Effect.succeed(past));
  return store;
};
const loadWith = async (past: PastTest | null) =>
  run((await opened(past)).entities);
const refusal = async (past: PastTest | null) =>
  failed((await opened(past)).entities);

describe("an entity file that cannot be read", () => {
  it("fails the load with BAD_FILE when nothing reads past it", async () => {
    put(STRANGER, broken("stranger"));
    expect(await refusal(null)).toMatchObject({
      code: "BAD_FILE",
      path: STRANGER,
    });
  });

  it("is read past when every condition of the rule holds, and listed as skipped", async () => {
    put(STRANGER, broken("stranger"));
    const asked: [string, string][] = [];
    const seen = await loadWith((rel, id) => {
      asked.push([rel, id]);
      return true;
    });
    expect(seen.map.has("stranger")).toBe(false);
    expect(seen.map.has("hollis")).toBe(true);
    expect(seen.paths.has(STRANGER)).toBe(true);
    expect(seen.skipped).toHaveLength(1);
    expect(seen.skipped[0]).toMatchObject({
      path: STRANGER,
      text: broken("stranger"),
    });
    expect(asked).toEqual([[STRANGER, "stranger"]]);
  });

  it("reads past a header id in plain quotes", async () => {
    put(STRANGER, broken("stranger").replace("id: stranger", 'id: "stranger"'));
    expect((await loadWith(yes)).skipped).toHaveLength(1);
  });

  it("fails with BAD_FILE (not an internal error) when no test was set, whatever the header", async () => {
    put(STRANGER, broken("stranger"));
    const e = await refusal(null);
    expect(e.code).toBe("BAD_FILE");
    expect(e.message).toContain(STRANGER);
  });

  describe("each condition failing alone gives the generic BAD_FILE", () => {
    const cases: Record<string, { text: string; past?: PastTest }> = {
      "the test says no": { text: broken("stranger"), past: () => false },
      "the header states no id": {
        text: broken("stranger").replace("id: stranger\n", ""),
      },
      "the header states two ids": {
        text: broken("stranger").replace(
          "id: stranger\n",
          "id: stranger\nid: stranger\n",
        ),
      },
      "the header states another id than the file name": {
        text: broken("other"),
      },
      "a secret line does not read": {
        text: broken("stranger", "secret: broken\n"),
      },
      "the header does not close": {
        text: "---\nbardo: npc\nid: stranger\nat: [old-mill\n",
      },
    };
    for (const [name, c] of Object.entries(cases))
      it(name, async () => {
        put(STRANGER, c.text);
        const asked: string[] = [];
        const e = await refusal((rel) => {
          asked.push(rel);
          return (c.past ?? yes)(rel, "");
        });
        expect(e.code).toBe("BAD_FILE");
        expect(e.path).toBe(STRANGER);
        if (name !== "the test says no") expect(asked).toEqual([]);
      });
  });

  describe("is read past only while no other file has its id", () => {
    it("a valid file of another folder with the same name", async () => {
      put(STRANGER, broken("stranger"));
      put("things/stranger.md", file("thing", "stranger"));
      expect((await refusal(yes)).code).toBe("BAD_FILE");
    });

    it("a file of factions/ that holds no faction, with the same name", async () => {
      put(STRANGER, broken("stranger"));
      put("factions/stranger.md", "not an entity at all\n");
      const e = await refusal(yes);
      expect(e).toMatchObject({ code: "BAD_FILE", path: STRANGER });
    });

    it("a second unreadable file of another folder with the same name", async () => {
      put(STRANGER, broken("stranger"));
      put("places/stranger.md", file("place", "stranger", "name: [x\n"));
      expect((await refusal(yes)).code).toBe("BAD_FILE");
    });

    it("two unreadable files of different names are both read past", async () => {
      put(STRANGER, broken("stranger"));
      put("npcs/second.md", broken("second"));
      const seen = await loadWith(yes);
      expect(seen.skipped.map((s) => s.path).sort()).toEqual([
        "npcs/second.md",
        STRANGER,
      ]);
    });
  });

  describe("the test is asked only after a read failed, and not again while it is worked out", () => {
    it("is never asked when every file reads", async () => {
      let asked = 0;
      await loadWith(() => {
        asked++;
        return true;
      });
      expect(asked).toBe(0);
    });

    it("can read the entities itself, and is asked again for the next failure", async () => {
      put(STRANGER, broken("stranger"));
      const store = await run(openStore(dir));
      let asks = 0;
      const inner: string[] = [];
      store.pastUnreadableBy(
        Effect.gen(function* () {
          asks++;
          // what a party view does: read the campaign, which fails on the broken file too
          inner.push((yield* Effect.result(store.entities))._tag);
          return yes;
        }),
      );
      expect(await run(store.entity("stranger"))).toBeNull();
      expect(asks).toBeGreaterThanOrEqual(2);
      expect(inner.slice(0, 2)).toEqual(["Failure", "Failure"]);
      const again = await run(store.entity("stranger"));
      expect(again).toBeNull();
    });
  });

  describe("entity(id)", () => {
    it("returns null for a file read past, and BAD_FILE when it may not be", async () => {
      put(STRANGER, broken("stranger"));
      expect(await run((await opened(yes)).entity("stranger"))).toBeNull();
      expect((await failed((await opened(null)).entity("stranger"))).code).toBe(
        "BAD_FILE",
      );
      expect(
        (await failed((await opened(() => false)).entity("stranger"))).code,
      ).toBe("BAD_FILE");
    });

    it("refuses a file whose header does not read as strictly", async () => {
      put(STRANGER, broken("stranger", "secret: broken\n"));
      expect((await failed((await opened(yes)).entity("stranger"))).code).toBe(
        "BAD_FILE",
      );
    });

    it("returns a file that reads without loading the other files", async () => {
      put(STRANGER, broken("stranger"));
      for (const past of [null, yes]) {
        const found = await run((await opened(past)).entity("hollis"));
        expect(found?.header.id).toBe("hollis");
      }
    });

    it("does not read past an error that is not a file that cannot be read", async () => {
      put(STRANGER, broken("stranger"));
      let listings = 0;
      const layer = Layer.effect(FileSystem.FileSystem)(
        Effect.gen(function* () {
          const real = yield* FileSystem.FileSystem;
          return {
            ...real,
            readDirectory: (p: string, o?: { readonly recursive?: boolean }) =>
              p.endsWith("npcs") && listings++ === 0
                ? Effect.fail(new Error("listing failed once"))
                : real.readDirectory(p, o),
          } as unknown as FileSystem.FileSystem;
        }),
      ).pipe(Layer.provide(NodeServices.layer));
      const r = await Effect.runPromise(
        Effect.result(
          openStore(dir).pipe(
            Effect.flatMap((s) => {
              s.pastUnreadableBy(Effect.succeed(yes));
              return s.entity("stranger");
            }),
            Effect.provide(layer),
            Effect.provide(Path.layer),
          ),
        ) as Effect.Effect<{ _tag: string; failure?: { code: string } }>,
      );
      expect(r._tag).toBe("Failure");
      expect(r.failure?.code).toBe("INTERNAL");
    });

    it("returns a file that reads, with a test set", async () => {
      const found = await run((await opened(yes)).entity("hollis"));
      expect(found?.header.id).toBe("hollis");
    });

    it("finds a file only when the folder lists it as named", async () => {
      const store = await opened(null);
      await run(store.listMarkdown("npcs"));
      put("npcs/late.md", file("npc", "late", "at: old-mill\n"));
      expect(await run(store.entity("late"))).toBeNull();
      expect((await run((await opened(null)).entity("late")))?.header.id).toBe(
        "late",
      );
    });

    it("does not read past a file that is listed but whose listing was taken before", async () => {
      const store = await opened(yes);
      await run(store.listMarkdown("npcs"));
      put(STRANGER, broken("stranger"));
      expect(await run(store.entity("stranger"))).toBeNull();
    });
  });

  describe("a file that another file's id names", () => {
    it("is not read past while a readable file holds the id, whatever its name", async () => {
      put(STRANGER, broken("stranger"));
      put("npcs/zzz.md", file("npc", "stranger", "at: old-mill\n"));
      const r = await Effect.runPromise(
        Effect.result(
          Effect.gen(function* () {
            const store = yield* openStore(dir);
            store.pastUnreadableBy(Effect.succeed(yes));
            return yield* store.entities;
          }).pipe(Effect.provide(NodeServices.layer)),
        ),
      );
      expect(r._tag === "Success" ? "read" : r.failure.code).toBe("BAD_FILE");
    });
  });

  describe("files of several folders", () => {
    it("fail on the second of two with one id, naming them in the folders' order", async () => {
      put("things/dup.md", file("thing", "dup"));
      put("npcs/dup.md", file("npc", "dup", "at: old-mill\n"));
      put("places/dup.md", file("place", "dup"));
      const e = await refusal(null);
      expect(e).toMatchObject({
        code: "BAD_FILE",
        message: "places/dup.md and npcs/dup.md both use the id dup.",
      });
    });

    it("keep an id a file of factions/ shares, whatever order they are listed in", async () => {
      put("factions/dup.md", file("faction", "dup"));
      put("things/dup.md", file("thing", "dup"));
      put("characters/dup.md", file("character", "dup", "at: old-mill\n"));
      const e = await refusal(null);
      expect(e.message).toBe(
        "things/dup.md and characters/dup.md both use the id dup.",
      );
      rmSync(join(dir, "things/dup.md"));
      const seen = await loadWith(null);
      expect(seen.map.get("dup")?.path).toBe("characters/dup.md");
      expect(seen.paths.has("factions/dup.md")).toBe(true);
    });
  });

  describe("the text a failed read leaves behind", () => {
    it("is not what a failed read, made after another one, is judged by", async () => {
      put(STRANGER, broken("stranger"));
      const store = await run(openStore(dir));
      store.pastUnreadableBy(
        Effect.sync(() => {
          // the file is replaced while the test is worked out: now it cannot be read at all
          rmSync(join(dir, STRANGER));
          mkdirSync(join(dir, STRANGER));
          return yes;
        }),
      );
      expect((await failed(store.entities)).code).toBe("BAD_FILE");
    });
  });

  describe("what a command saw of the entity files", () => {
    const addPlan = (id: string) =>
      plan({
        command: "add",
        summary: `Add ${id}.`,
        output: id,
        changes: [
          {
            path: `npcs/${id}.md`,
            content: file("npc", id, "at: old-mill\n"),
          },
        ],
      });
    const NOON = new Date(2031, 5, 7, 12, 0, 0);
    const withStore = () =>
      run(openStore(dir, { now: () => NOON, settleMs: 0 }));

    it("keeps what the first read of a file saw when the read is made again", async () => {
      put("npcs/flip.md", file("npc", "flip", "at: old-mill\n"));
      put(STRANGER, broken("stranger"));
      const store = await withStore();
      store.pastUnreadableBy(
        Effect.sync(() => {
          // while the test is worked out the file goes: it is a link to nothing now
          rmSync(join(dir, "npcs/flip.md"));
          symlinkSync("nowhere.md", join(dir, "npcs/flip.md"));
          return yes;
        }),
      );
      await run(store.entities);
      const e = await failed(
        store.commit(() => Effect.succeed(addPlan("new"))),
      );
      expect(e.message).toContain("npcs/flip.md");
    });

    it("sees no file that only a later read of the world looked at", async () => {
      await run(
        (await withStore()).commit(() => Effect.succeed(addPlan("first"))),
      );
      const store = await withStore();
      await run(store.commit(() => Effect.succeed(addPlan("second"))));
      const e = await failed(
        store.commit(() =>
          Effect.succeed(
            plan({
              command: "add",
              summary: "Rewrite Hollis.",
              output: "hollis",
              changes: [
                {
                  path: "npcs/hollis.md",
                  content: file("npc", "hollis", "at: old-mill\n"),
                },
              ],
            }),
          ),
        ),
      );
      expect(e.message).toContain("npcs/hollis.md");
    });

    it("decides a plan that writes a file whose id another file holds without refusing it", async () => {
      const store = await withStore();
      const done = await run(
        store.commit(() =>
          Effect.succeed(
            plan({
              command: "add",
              summary: "Add wren again.",
              output: "wren",
              changes: [
                {
                  path: "npcs/wren.md",
                  content: file("npc", "wren", "at: old-mill\n"),
                },
              ],
            }),
          ),
        ),
      );
      expect(done).toBeDefined();
    });
  });
});

describe("a GM-only copy of an id, for a party view", () => {
  const COPY = "npcs/hollis-copy.md";
  const withCopies = async (copies: boolean | undefined) => {
    const store = await run(openStore(dir));
    if (copies !== undefined)
      store.pastUnreadableBy(Effect.succeed(yes), copies);
    return store;
  };

  it("refuses with BAD_FILE naming both files unless the view asks to read past copies", async () => {
    put(COPY, file("npc", "hollis", "at: old-mill\n"));
    for (const asked of [undefined, false]) {
      const e = await failed((await withCopies(asked)).entities);
      expect(e.code).toBe("BAD_FILE");
      expect(e.message).toContain("npcs/hollis.md");
      expect(e.message).toContain(COPY);
    }
  });

  it("reads past a copy and lists it, with its text, as a copy", async () => {
    const text = file("npc", "hollis", "at: old-mill\n");
    put(COPY, text);
    const seen = await run((await withCopies(true)).entities);
    expect(seen.map.get("hollis")?.path).toBe("npcs/hollis.md");
    expect(seen.copies).toEqual([{ path: COPY, text }]);
    expect(seen.paths.has(COPY)).toBe(true);
    expect(seen.skipped).toEqual([]);
  });

  it("lists no copies when there are none", async () => {
    const seen = await run((await withCopies(true)).entities);
    expect(seen.copies).toEqual([]);
  });

  it("reads past an unreadable copy of a party character's file, as a copy and not as skipped", async () => {
    put("npcs/wren.md", broken("wren"));
    const seen = await run((await withCopies(true)).entities);
    expect(seen.map.get("wren")?.path).toBe("characters/wren.md");
    expect(seen.copies.map((c) => c.path)).toEqual(["npcs/wren.md"]);
    expect(seen.skipped).toEqual([]);
  });

  it("reads past a copy whose file name differs from its id", async () => {
    put("npcs/gossip.md", file("npc", "hollis", "at: old-mill\n"));
    const seen = await run((await withCopies(true)).entities);
    expect(seen.copies.map((c) => c.path)).toEqual(["npcs/gossip.md"]);
  });

  it("still refuses a file that is not a copy of anything", async () => {
    put(COPY, file("npc", "hollis", "at: old-mill\n"));
    put(STRANGER, broken("stranger"));
    const store = await withCopies(true);
    const seen = await run(store.entities);
    expect(seen.copies.map((c) => c.path)).toEqual([COPY]);
    expect(seen.skipped.map((s) => s.path)).toEqual([STRANGER]);
    const none = await run(openStore(dir));
    none.pastUnreadableBy(
      Effect.succeed(() => false),
      true,
    );
    expect((await failed(none.entities)).code).toBe("BAD_FILE");
  });

  it("refuses under the lock, where a command that writes decides, and then reads strictly", async () => {
    put(COPY, file("npc", "hollis", "at: old-mill\n"));
    const store = await withCopies(true);
    expect((await run(store.entities)).copies).toHaveLength(1);
    const e = await failed(store.locked(Effect.succeed(1)));
    expect(e.code).toBe("BAD_FILE");
    expect(e.message).toContain(COPY);
    expect((await failed(store.entities)).code).toBe("BAD_FILE");
  });

  it("takes the lock without a refusal when no copy is read past", async () => {
    put(COPY, file("npc", "hollis", "at: old-mill\n"));
    const store = await withCopies(false);
    expect((await failed(store.entities)).code).toBe("BAD_FILE");
    const plainDir = copyExample();
    try {
      const other = await run(openStore(plainDir));
      other.pastUnreadableBy(Effect.succeed(yes), true);
      expect(await run(other.locked(Effect.succeed(1)))).toBe(1);
    } finally {
      cleanup(plainDir);
    }
  });

  describe("a copy in factions/, which is never a failure", () => {
    const FACTION = "factions/hollis-guild.md";
    const guild = (extra = "") =>
      file("faction", "hollis", `shown_as: "the Guild"\n${extra}`);
    for (const copies of [undefined, false, true])
      for (const [state, text] of [
        ["readable", guild()],
        ["broken", guild("facts: [broken\n")],
      ] as const)
        it(`is listed as a copy and never the entity, ${state}, copies ${copies}`, async () => {
          put(FACTION, text);
          const seen = await run((await withCopies(copies)).entities);
          expect(seen.map.get("hollis")?.path).toBe("npcs/hollis.md");
          expect(seen.copies).toEqual([{ path: FACTION, text }]);
          expect(seen.skipped).toEqual([]);
        });

    it("lists no faction that shares no id, and no faction file that is the entity", async () => {
      put("factions/guild.md", file("faction", "guild"));
      put("factions/other.md", "not an entity at all\n");
      const seen = await run((await withCopies(true)).entities);
      expect(seen.map.get("guild")?.path).toBe("factions/guild.md");
      expect(seen.copies).toEqual([]);
    });

    it("lists a file of factions/ that is no faction, by the id of its header or its name", async () => {
      put("factions/hollis-npc.md", file("npc", "hollis", "at: old-mill\n"));
      put("factions/hollis.md", "---\nid: hollis\nnot a header\n");
      const seen = await run((await withCopies(true)).entities);
      expect(seen.copies.map((c) => c.path).sort()).toEqual([
        "factions/hollis-npc.md",
        "factions/hollis.md",
      ]);
    });

    it("lists the copy the same when a command that writes asks, which a faction's never refuses", async () => {
      put(FACTION, guild());
      const store = await withCopies(true);
      expect(await run(store.locked(Effect.succeed(1)))).toBe(1);
    });
  });

  describe("a probe that answers without the lock", () => {
    const noop = () => ({ noop: true as const, output: 1 });
    const refusal = () => refuse("UNKNOWN_THREAD", "No thread has this id.");

    it("answers when no copy is read past", async () => {
      const store = await withCopies(true);
      expect(await run(store.commitProbed(noop))).toMatchObject({ noop: true });
      expect((await failed(store.commitProbed(refusal))).code).toBe(
        "UNKNOWN_THREAD",
      );
    });

    for (const [name, decide] of [
      ["a no-op", noop],
      ["a refusal", refusal],
    ] as const)
      it(`refuses ${name} with BAD_FILE when a copy is read past, and reads strictly after`, async () => {
        put(COPY, file("npc", "hollis", "at: old-mill\n"));
        const store = await withCopies(true);
        expect((await run(store.entities)).copies).toHaveLength(1);
        expect((await failed(store.commitProbed(decide))).code).toBe(
          "BAD_FILE",
        );
        expect((await failed(store.entities)).code).toBe("BAD_FILE");
      });

    it("answers a no-op as it did when the view reads nothing past", async () => {
      put(COPY, file("npc", "hollis", "at: old-mill\n"));
      const store = await withCopies(false);
      expect(await run(store.commitProbed(noop))).toMatchObject({ noop: true });
    });
  });
});
