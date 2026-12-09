// Issue #68: the tag a hidden teller's told claims carry is keyed by the campaign's secret.
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/campaign/config.ts";
import { isRemoval } from "../src/commands/plan.ts";
import { decideTell } from "../src/commands/tell.ts";
import { isRefusal } from "../src/errors.ts";
import { sha256Hex } from "../src/hash.ts";
import type { Claim } from "../src/knowledge/knowledge.ts";
import {
  legacyTellerTag,
  tellerTag,
  toldClaimId,
  toldClaims,
} from "../src/knowledge/telling.ts";
import type { CommitContext, Entity, Knowledge } from "../src/world.ts";

const A = "a".repeat(32);
const B = "b".repeat(32);

describe("tellerTag", () => {
  it("is the id for a teller the party knows, and a keyed tag for a hidden one", () => {
    expect(tellerTag("hollis", false, A)).toBe("hollis");
    const tag = tellerTag("rook", true, A);
    expect(tag).toMatch(/^x[0-9a-f]{12}$/);
    expect(tag).toBe(tellerTag("rook", true, A));
    expect(tag).not.toBe(legacyTellerTag("rook"));
    expect(tag).not.toBe(tellerTag("rook", true, B));
    expect(tag).not.toBe(tellerTag("sister-ide", true, A));
  });
  it("legacyTellerTag is x plus 12 hex of the bare sha256 of the id", () => {
    expect(legacyTellerTag("rook")).toBe(`x${sha256Hex("rook").slice(0, 12)}`);
  });
});

const claim = (id: string, extra: Partial<Claim> = {}): Claim => ({
  id,
  holder: "ide",
  about: { kind: "place", id: "inn" },
  mode: "observed",
  aware: true,
  state: "active",
  asserts: "The mill is haunted.",
  source: { kind: "observation", ref: "owner" },
  sourceRevision: 1,
  at: 1,
  secret: false,
  ...extra,
});
const input = (over: Partial<Parameters<typeof toldClaims>[0]> = {}) => ({
  voiced: [{ claim: claim("c1"), uncertain: false }],
  teller: "ide",
  listener: "wren",
  eventId: "ev2",
  at: 2,
  existing: [] as Claim[],
  salt: "",
  ...over,
});

describe("toldClaims with a legacy tag", () => {
  const tag = tellerTag("ide", true, A);
  const old = legacyTellerTag("ide");
  it("names a new claim by the keyed tag", () => {
    const [made] = toldClaims(input({ tag, legacyTag: old }));
    expect(made?.id).toBe(toldClaimId(tag, "ev2", "c1", ""));
    expect(made?.id.startsWith(`told.${tag}.`)).toBe(true);
  });
  it("counts a claim held under the legacy tag, so the same telling is not made twice", () => {
    const held = {
      ...claim(toldClaimId(old, "ev1", "c1", "")),
      holder: "wren",
      mode: "told" as const,
    };
    expect(
      toldClaims(input({ tag, legacyTag: old, existing: [held] })),
    ).toEqual([]);
    // without the legacy tag it would be told again
    expect(toldClaims(input({ tag, existing: [held] }))).toHaveLength(1);
  });
});

describe("decideTell and the secret", () => {
  const ent = (id: string, kind: "npc" | "character", extra = {}): Entity => ({
    path: `${kind === "npc" ? "npcs" : "characters"}/${id}.md`,
    header: {
      bardo: 1,
      id,
      kind,
      name: id,
      at: "inn",
      facts: {},
      secrets: {},
      ...extra,
    } as unknown as Entity["header"],
    body: "",
  });
  const entities = new Map<string, Entity>([
    ["ide", ent("ide", "npc", { shownAs: "a hooded pilgrim" })],
    ["wren", ent("wren", "character")],
    [
      "inn",
      {
        path: "places/inn.md",
        header: {
          bardo: 1,
          id: "inn",
          kind: "place",
          name: "Inn",
          facts: {},
          secrets: {},
        } as unknown as Entity["header"],
        body: "",
      },
    ],
  ]);
  const know = (holder: string): Knowledge => ({
    path: `knowledge/${holder}.md`,
    holder,
    text: null,
    claims: holder === "ide" ? [claim("c1")] : [],
  });
  const run = (ctx: CommitContext) =>
    decideTell(
      {
        teller: "ide",
        listener: "wren",
        about: "inn",
        topics: [],
        reason: null,
      },
      {
        config: { ...defaultConfig("T"), party: ["wren"] },
        entities,
        knowledge: know,
      },
      ctx,
    );
  const base = {
    seq: 2,
    ts: "2026-11-18T10:00:00.000Z",
    today: "2026-11-18",
    minute: 0,
  };

  it("refuses a hidden teller with INTERNAL when the context holds no secret", () => {
    const r = run(base);
    expect(isRefusal(r) && r.code).toBe("INTERNAL");
  });
  it("tags the told claim with the keyed tag when it does", () => {
    const r = run({ ...base, secret: () => A });
    expect(isRefusal(r) ? r.code + r.message : "ok").toBe("ok");
    const text = JSON.stringify(
      "changes" in r ? r.changes.filter((c) => !isRemoval(c)) : r,
    );
    expect(text).toContain(`told.${tellerTag("ide", true, A)}.`);
    expect(text).not.toContain(legacyTellerTag("ide"));
  });
});
