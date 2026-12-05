// Issue #75: a refusal of text that must be one line names what is wrong with it (a tab, an
// HTML comment marker), where it said only "must be one line of up to N characters".
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { badLine, validLine } from "../src/commands/plan.ts";

const text = fc
  .array(
    fc.constantFrom(
      "a",
      "é",
      " ",
      "\t",
      "\n",
      "\r",
      "\u0007",
      "\u2028",
      "<!--",
      "-->",
    ),
    { maxLength: 12 },
  )
  .map((parts) => parts.join(""));

describe("badLine", () => {
  it("names one fault, and the text has it", () => {
    fc.assert(
      fc.property(text, fc.integer({ min: 1, max: 20 }), (s, max) => {
        fc.pre(!validLine(s, max));
        const said = badLine("The text", s, max);
        const fault = said.slice(0, said.indexOf(": it must be one line"));
        const faults: Record<string, boolean> = {
          "is empty": s.trim() === "",
          "characters long": s.length > max,
          "holds a line break": /[\n\r\u2028\u2029]/.test(s),
          "holds a tab": s.includes("\t"),
          "holds a control character": /\p{Cc}/u.test(s),
          "holds an HTML comment marker": /<!--|-->/.test(s),
          "starts or ends with a blank": s !== s.trim(),
        };
        const named = Object.keys(faults).filter((k) => fault.includes(k));
        expect(named, said).toHaveLength(1);
        expect(faults[named[0] ?? ""], said).toBe(true);
      }),
    );
  });
});
