import { describe, expect, it } from "vitest";
import { madeId } from "../src/campaign/path.ts";
import { hmacSha256Hex, madeHash, sha256Hex } from "../src/hash.ts";
import { questId } from "../src/story/quests.ts";
import { clueId, threadId } from "../src/story/threads.ts";
import { entityId, subSeed } from "../src/world/dna.ts";

const dna = { seed: "pinned-seed", generators: { town: 3 }, constraints: {} };

describe("made ids and hashes are pinned", () => {
  it("keeps the SHA-256 and HMAC output", () => {
    expect(sha256Hex("bardo")).toBe(
      "cd8c65bb20a01bb9720c419ec16a9b930fdce9f4abe6ba711362940793cb2564",
    );
    expect(sha256Hex(new Uint8Array([0, 1, 2, 255]))).toBe(
      "3d1f57c984978ef98a18378c8166c1cb8ede02c03eeb6aee7e2f121dfeee3e56",
    );
    expect(hmacSha256Hex("secret", "message")).toBe(
      "8b5f48702995c1598c573db1e21866a9b825d4a794d169d7060a03605796360b",
    );
    expect(madeHash("salt", "th", 7)).toBe("a7e2d6b2d7ff");
    expect(madeHash("salt", "made", 12, "torch")).toBe("ef9738bf7601");
  });

  it("keeps the thread, clue, quest and thing ids", () => {
    expect(threadId(5, "campaign-secret")).toBe("th897324a93a2b");
    expect(threadId(0, "campaign-secret")).toBe("th8fbb97fd9e4c");
    expect(clueId(5, "campaign-secret")).toBe("cl98dfcc18f1a0");
    expect(questId(5, "campaign-secret")).toBe("qcbcb8ac12a3a");
    expect(madeId("torch", 12, "campaign-secret")).toBe("torch-ec05b977c1d66");
  });

  it("keeps the world dna ids and seeds", () => {
    expect(entityId(dna, "town", ["a", "b"])).toBe("town_4dd3f57dec90307e9c4c");
    expect(subSeed(dna, "town", ["a", "b"])).toBe(940795447);
  });
});
