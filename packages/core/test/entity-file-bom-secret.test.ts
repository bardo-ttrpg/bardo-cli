import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EntityFileError, parseEntityFile } from "../src/entity/entityFile.ts";
import { stripForPlayer } from "../src/secrets.ts";
import {
  recoverProtected,
  skippedProtection,
  strictHeaderId,
} from "../src/views/recover.ts";

const BOM = String.fromCharCode(0xfeff);

const file = (header: string, body = "Text.\n\n## GM only\n\nHIDDEN\n") =>
  `---\nbardo: npc\nid: ghost\nname: "Ghost"\nshown_as: "a shade"\n${header}---\n\n${body}`;

const SAMPLES = [
  file(`secret:\n  owes: "forty crowns"\n`),
  file(`at: [lantern-inn\nsecret:\n  owes: "forty crowns"\n`),
  file(""),
  file(`secret:\n  owes: "forty crowns"\n`).replace(/\n/g, "\r\n"),
];

describe("a leading byte-order mark", () => {
  it("is no part of the file: every reader of the header reads it as without", () => {
    for (const text of SAMPLES) {
      const read = (t: string) => {
        try {
          return parseEntityFile(t);
        } catch (e) {
          return e instanceof EntityFileError ? e.code : e;
        }
      };
      expect(read(BOM + text)).toEqual(read(text));
      expect(strictHeaderId(BOM + text)).toBe(strictHeaderId(text));
      expect(skippedProtection(BOM + text)).toEqual(skippedProtection(text));
      expect(recoverProtected(BOM + text)).toEqual(recoverProtected(text));
      expect(stripForPlayer(BOM + text)).toBe(stripForPlayer(text));
    }
  });

  it("parses to the entity, with its secret, and strips the GM-only part for a player", () => {
    const text = BOM + SAMPLES[0];
    expect(parseEntityFile(text).header?.secret).toEqual({
      owes: "forty crowns",
    });
    expect(strictHeaderId(text)).toBe("ghost");
    expect(skippedProtection(text)?.protection?.secrets).toContain(
      "forty crowns",
    );
    expect(stripForPlayer(text)).not.toMatch(/forty crowns|HIDDEN/);
  });

  it("changes nothing in any file, for any body", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (body) => {
        const text = file(`secret:\n  owes: "forty crowns"\n`, body);
        expect(stripForPlayer(BOM + text)).toBe(stripForPlayer(text));
        expect(parseEntityFile(BOM + text).header).toEqual(
          parseEntityFile(text).header,
        );
      }),
    );
  });
});

describe("an unindented key straight after an empty secret:", () => {
  const flat = file(`secret:\nowes: "forty crowns"\n`);

  it("is refused by the parser, naming its line", () => {
    try {
      parseEntityFile(flat);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(EntityFileError);
      expect((e as EntityFileError).code).toBe("BAD_BLOCK");
      expect((e as EntityFileError).line).toBe(7);
    }
  });

  it("still parses where a known key follows, or the secret holds a line", () => {
    expect(() =>
      parseEntityFile(file(`secret:\nat: lantern-inn\n`)),
    ).not.toThrow();
    expect(() =>
      parseEntityFile(file(`secret:\n  a: 1\nnote: "x"\n`)),
    ).not.toThrow();
    expect(() => parseEntityFile(file(`secret:\n`))).not.toThrow();
  });

  it("is not read past: the exact reader refuses it, the forgiving one hides the value", () => {
    expect(skippedProtection(flat)).toBeNull();
    expect(recoverProtected(flat)?.secrets).toContain("forty crowns");
  });

  it("hides the items of a list under it too", () => {
    const text = file(
      `secret:\nowes:\n  - "forty crowns"\n  - "a name"\nnote: "open"\n`,
    );
    expect(recoverProtected(text)?.secrets).toEqual(["forty crowns", "a name"]);
    expect(skippedProtection(text)).toBeNull();
  });

  it("does not make the next key a secret when the secret already has one", () => {
    const text = file(`secret:\n  a: "kept secret"\nnote: "open"\n`);
    expect(recoverProtected(text)?.secrets).toEqual(["kept secret"]);
    expect(skippedProtection(text)).not.toBeNull();
  });
});
