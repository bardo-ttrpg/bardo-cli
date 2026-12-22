// Mutation tests for guideSync.ts (#60), driven directly. In-process, no build needed.
import {
  GUIDE_PATH,
  guideEdited,
  guideGap,
  modulesOn,
  NOTES_HEADING,
  type Plan,
  parseConfig,
  renderGuide,
} from "@bardo/core";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { bardoError } from "../src/errors.ts";
import { guideSyncOf } from "../src/guideSync.ts";
import { guideBody } from "../src/templates/guide.ts";

const configOf = (modules: readonly string[]) =>
  JSON.stringify({ bardo: 2, name: "T", modules });
const parsed = (text: string) => {
  const c = parseConfig(text);
  if (!c.ok) throw new Error("the test's config does not read");
  return {
    on: modulesOn(c.config),
    body: guideBody(c.config.name, modulesOn(c.config)),
  };
};
/** Bardo's guide with a hand edit above its notes. */
const handEdited = (modules: readonly string[]) => {
  const { on, body } = parsed(configOf(modules));
  return renderGuide(body, on).replace(
    NOTES_HEADING,
    `mine\n\n${NOTES_HEADING}`,
  );
};

const sync = (files: Record<string, string>) => {
  const written: string[] = [];
  return {
    written,
    ...guideSyncOf({
      readRaw: (rel) => Effect.succeed(files[rel] ?? null),
      own: () => Effect.void,
      writeAtomic: (rel) => Effect.sync(() => void written.push(rel)),
    }),
  };
};
const switching = (config: string) =>
  ({
    command: "module",
    data: {},
    changes: [{ path: "bardo.json", content: config }],
  }) as unknown as Plan<unknown>;
const opts = { always: false, force: false, seq: 3, token: "t" };

describe("guideSync", () => {
  it("plans nothing without a config it can read", async () => {
    const s = sync({});
    expect(await Effect.runPromise(s.guidePlan(null, opts))).toBeNull();
  });

  it("refuses a module switch over hand edits, saying what would be out of step", async () => {
    const s = sync({ [GUIDE_PATH]: handEdited(["combat"]) });
    for (const [modules, what] of [
      [["economy"], "other modules"],
      [[], "modules that are off"],
    ] as const) {
      expect(
        await Effect.runPromise(s.guideBlocks(switching(configOf(modules)))),
      ).toEqual(guideEdited(`switch modules and leave it describing ${what}`));
    }
  });

  it("lets a switch through when the guide cannot be read", async () => {
    const s = guideSyncOf({
      readRaw: () => Effect.fail(bardoError("BAD_FILE", "no")),
      own: () => Effect.void,
      writeAtomic: () => Effect.void,
    });
    expect(
      await Effect.runPromise(s.guideBlocks(switching(configOf([])))),
    ).toBeNull();
  });

  it("leaves a hand-edited guide and says how far it is out of step", async () => {
    const text = handEdited(["combat"]);
    const config = configOf(["economy"]);
    const s = sync({ "bardo.json": config, [GUIDE_PATH]: text });
    const got = await Effect.runPromise(s.syncGuide(opts));
    const { on, body } = parsed(config);
    expect(got).toEqual({
      code: "GUIDE_EDITED",
      message: `${GUIDE_PATH} has hand edits outside ${NOTES_HEADING}, so Bardo left it as it is, and ${guideGap(text, on, body)}. Move your text under ${NOTES_HEADING} and run bardo guide --write, or run bardo guide --write --force, which keeps ${NOTES_HEADING} and saves a copy of the old file in .bardo/.`,
      path: GUIDE_PATH,
    });
    expect(s.written).toEqual([]);
  });

  it("keeps no copy of a guide without hand edits", async () => {
    const { on, body } = parsed(configOf(["combat"]));
    const s = sync({
      "bardo.json": configOf(["economy"]),
      [GUIDE_PATH]: renderGuide(body, on),
    });
    expect(await Effect.runPromise(s.syncGuide(opts))).toMatchObject({
      kept: null,
    });
    expect(s.written).toEqual([GUIDE_PATH]);
  });
});
