// Issue #125 review: a file system failure names the campaign file, never the machine's path, and
// on Windows an EPERM (a file another program is deleting) is no permission to give back.
import { describe, expect, it } from "vitest";
import { fileFailure } from "../src/store.ts";

describe("fileFailure (issue #125)", () => {
  it("on Windows an EPERM is no permission to give back: INTERNAL naming the file", () => {
    const eperm = Object.assign(
      new Error("EPERM: operation not permitted, open '/x/npcs/a.md'"),
      {
        code: "EPERM",
        syscall: "open",
      },
    );
    expect(fileFailure("npcs/a.md", "read", eperm, "win32")).toMatchObject({
      code: "INTERNAL",
      message: "npcs/a.md could not be read: file system error EPERM (open).",
      path: "npcs/a.md",
    });
    expect(fileFailure("npcs/a.md", "read", eperm, "linux")).toMatchObject({
      code: "BAD_FILE",
      message:
        "npcs/a.md cannot be read: Bardo may not read it (operation not permitted).",
    });
    expect(fileFailure("npcs/a.md", "write", eperm, "win32")).toMatchObject({
      code: "INTERNAL",
      message:
        "npcs/a.md could not be written: file system error EPERM (open).",
    });
  });
});
