// The one sentence the player pastes into their agent is the same, word for word, in the README, docs/install.md
// and the site (bardo-site's site.config.ts, llms.txt and start.md).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SENTENCE = "Install Bardo from bardo.gg and start a new game with me.";
const read = (path: string) =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

/** The text block right under the first heading that holds the sentence. */
const block = (text: string) =>
  [...text.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => m[1]?.trim());

describe("the just-ask sentence", () => {
  for (const file of ["README.md", "docs/install.md"])
    it(`${file} leads with it in a text block and names the plugin command`, () => {
      const text = read(file);
      expect(block(text)).toEqual([SENTENCE]);
      expect(text.indexOf(SENTENCE)).toBeLessThan(text.indexOf("curl -fsSL"));
      expect(text).toContain("/bardo:new-game");
      expect(text).toContain("## Do it yourself");
    });
});
