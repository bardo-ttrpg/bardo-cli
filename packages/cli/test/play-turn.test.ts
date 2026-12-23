// The turn loop of bardo play, in-process: what is shown is always a reply the check passed.

import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TurnResult } from "@bardo/agents";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  campaignGuide,
  failClosed,
  GUIDE_CAP,
  onPath,
  type Problem,
  rewriteRequest,
  takeTurn,
  type Verdict,
} from "../src/play.ts";

const verdictArb: fc.Arbitrary<Verdict> = fc.oneof(
  fc.constant<Verdict>({ kind: "clean" }),
  fc.constant<Verdict>({ kind: "flagged", problems: ["HIDDEN_NAME"] }),
  fc.constant<Verdict>({ kind: "unchecked" }),
);

describe("takeTurn", () => {
  it("shows only a reply the check passed, and asks at most 1 + maxRewrites times", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(verdictArb, { minLength: 1, maxLength: 8 }),
        fc.integer({ min: 0, max: 5 }),
        async (verdicts, maxRewrites) => {
          const asked: string[] = [];
          const checked = new Map<string, Verdict>();
          const out = await takeTurn(
            {
              stopped: () => false,
              maxRewrites,
              ask: async (message): Promise<TurnResult> => {
                asked.push(message);
                return {
                  ok: true,
                  sessionId: null,
                  text: `draft ${asked.length}`,
                };
              },
              check: async (text) => {
                const v = verdicts[Math.min(checked.size, verdicts.length - 1)];
                if (v === undefined) throw new Error("no verdict");
                checked.set(text, v);
                return v;
              },
            },
            "I look around.",
          );
          expect(asked.length).toBeLessThanOrEqual(1 + maxRewrites);
          expect(asked[0]).toBe("I look around.");
          for (const m of asked.slice(1))
            expect(m).toBe(rewriteRequest(["HIDDEN_NAME"]));
          if (out.kind === "shown")
            expect(checked.get(out.text)).toEqual({ kind: "clean" });
          else expect(out.kind).not.toBe("failed");
        },
      ),
    );
  });

  it("reports a failed agent without checking anything", async () => {
    const out = await takeTurn(
      {
        maxRewrites: 3,
        stopped: () => false,
        ask: async () => ({ ok: false, sessionId: null, why: "timeout" }),
        check: async () => {
          throw new Error("nothing to check");
        },
      },
      "Hello.",
    );
    expect(out).toEqual({ kind: "failed", why: "timeout" });
  });

  it("does not rewrite when the check itself could not run", async () => {
    let asks = 0;
    const out = await takeTurn(
      {
        maxRewrites: 3,
        stopped: () => false,
        ask: async () => {
          asks++;
          return { ok: true, sessionId: null, text: "x" };
        },
        check: async () => ({ kind: "unchecked" }),
      },
      "Hello.",
    );
    expect(out.kind).toBe("unchecked");
    expect(asks).toBe(1);
  });
});

describe("rewriteRequest", () => {
  it("is fixed words for each kind of problem, once each", () => {
    const all: Problem[] = [
      "HIDDEN_NAME",
      "SECRET_VALUE",
      "GM_ONLY_TEXT",
      "UNREADABLE",
    ];
    const text = rewriteRequest([...all, ...all]);
    expect(text.match(/cannot be shown/g)).toHaveLength(1);
    expect(text.match(/someone the party has not learned/g)).toHaveLength(1);
    expect(text).toMatch(/secret/);
    expect(text).toMatch(/Game Master alone/);
    expect(text).toMatch(/control characters/);
  });
});

describe("onPath", () => {
  it("finds an executable in a folder of PATH, and nothing in an empty or missing one", () => {
    expect(
      onPath("node", `/nonexistent:${process.execPath.replace(/\/node$/, "")}`),
    ).toBe(process.platform !== "win32");
    expect(onPath("node", "")).toBe(false);
    expect(onPath("node", undefined)).toBe(false);
    expect(onPath("no-such-binary-bardo", process.env.PATH)).toBe(false);
  });
});

describe("an interrupt", () => {
  it("starts no agent once it is set, wherever it lands", async () => {
    for (const at of ["ask", "check"] as const) {
      let stopped = false;
      let asks = 0;
      const out = await takeTurn(
        {
          maxRewrites: 3,
          stopped: () => stopped,
          ask: async () => {
            asks++;
            if (at === "ask") stopped = true;
            return { ok: true, sessionId: null, text: "x" };
          },
          check: async () => {
            if (at === "check") stopped = true;
            return { kind: "flagged", problems: ["HIDDEN_NAME"] };
          },
        },
        "Hello.",
      );
      expect(out, at).toEqual({ kind: "stopped" });
      expect(asks, at).toBe(1);
    }
  });

  it("starts none when it was set before the line", async () => {
    let asks = 0;
    const out = await takeTurn(
      {
        maxRewrites: 3,
        stopped: () => true,
        ask: async () => {
          asks++;
          return { ok: true, sessionId: null, text: "x" };
        },
        check: async () => ({ kind: "clean" }),
      },
      "Hello.",
    );
    expect(out.kind).toBe("stopped");
    expect(asks).toBe(0);
  });
});

describe("failClosed", () => {
  it("turns a throwing or rejecting check into an unchecked verdict", async () => {
    expect(
      await failClosed(async () => {
        throw new Error("defect");
      })("x"),
    ).toEqual({ kind: "unchecked" });
    expect(await failClosed(async () => ({ kind: "clean" }))("x")).toEqual({
      kind: "clean",
    });
  });
});

describe("an agent that throws", () => {
  it("is a failed turn when it throws before it returns a promise", async () => {
    const out = await takeTurn(
      {
        maxRewrites: 3,
        stopped: () => false,
        ask: () => {
          throw new Error("sync");
        },
        check: async () => ({ kind: "clean" }),
      },
      "Hello.",
    );
    expect(out).toEqual({ kind: "failed", why: "exit" });
  });

  it("is a failed turn, never an exception", async () => {
    const out = await takeTurn(
      {
        maxRewrites: 3,
        stopped: () => false,
        ask: async () => {
          throw new Error("spawn exploded");
        },
        check: async () => ({ kind: "clean" }),
      },
      "Hello.",
    );
    expect(out).toEqual({ kind: "failed", why: "exit" });
  });
});

describe.skipIf(process.platform === "win32")("campaignGuide", () => {
  const made = mkdtempSync(join(tmpdir(), "bardo-guide-"));
  const camp = (name: string) => {
    const dir = join(made, name);
    mkdirSync(dir);
    return dir;
  };
  it("reads a plain AGENTS.md, and finds none where there is none", () => {
    const dir = camp("plain");
    expect(campaignGuide(dir)).toEqual({ kind: "none" });
    writeFileSync(join(dir, "AGENTS.md"), "# Guide\n");
    expect(campaignGuide(dir)).toEqual({ kind: "text", text: "# Guide\n" });
  });
  it("refuses a link, to a file outside the campaign or inside it", () => {
    const outside = join(made, "secret.txt");
    writeFileSync(outside, "TOP SECRET");
    const a = camp("out");
    symlinkSync(outside, join(a, "AGENTS.md"));
    expect(campaignGuide(a)).toEqual({ kind: "refused" });
    const b = camp("in");
    writeFileSync(join(b, "real.md"), "x");
    symlinkSync(join(b, "real.md"), join(b, "AGENTS.md"));
    expect(campaignGuide(b)).toEqual({ kind: "refused" });
  });
  it("refuses a file over the cap, and a folder", () => {
    const big = camp("big");
    writeFileSync(join(big, "AGENTS.md"), "a".repeat(GUIDE_CAP + 1));
    expect(campaignGuide(big)).toEqual({ kind: "refused" });
    writeFileSync(join(big, "AGENTS.md"), "a".repeat(GUIDE_CAP));
    expect(campaignGuide(big).kind).toBe("text");
    const dir = camp("dir");
    mkdirSync(join(dir, "AGENTS.md"));
    expect(campaignGuide(dir)).toEqual({ kind: "refused" });
  });
  it("refuses when the read fails after the check, and for a dangling link", () => {
    const dir = camp("swap");
    writeFileSync(join(dir, "AGENTS.md"), "x");
    const eloop = () => {
      throw Object.assign(new Error("ELOOP"), { code: "ELOOP" });
    };
    expect(campaignGuide(dir, eloop)).toEqual({ kind: "refused" });
    const dang = camp("dangling");
    symlinkSync(join(made, "nowhere"), join(dang, "AGENTS.md"));
    expect(campaignGuide(dang)).toEqual({ kind: "refused" });
  });
  it("cleans up", () => rmSync(made, { recursive: true, force: true }));
});

describe("the guides Bardo makes", () => {
  it("each example campaign's AGENTS.md is well under the cap bardo play sends", () => {
    const examples = join(import.meta.dirname, "../../../examples");
    const guides = readdirSync(examples).map((d) =>
      join(examples, d, "AGENTS.md"),
    );
    expect(guides.length).toBeGreaterThan(1);
    for (const file of guides)
      expect(statSync(file).size, file).toBeLessThan(GUIDE_CAP * 0.8);
  });
});
