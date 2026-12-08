// bardo set refuses the header's own fields as fact names (issue #68): a header field is not a
// fact, so set would add a fact of that name beside it instead of changing the header.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bardoIn, cleanup, copyExample } from "./helpers.ts";
import { SLOW } from "./slow.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made) cleanup(d);
});
const ok = async (dir: string, ...args: string[]) => {
  const r = await bardoIn(dir, ...args);
  expect(r.code, `${args.join(" ")}: ${r.stdout}${r.stderr}`).toBe(0);
  return r;
};
const code = async (dir: string, ...args: string[]) =>
  (
    (await bardoIn(dir, ...args, "--json")).json?.error as
      | { code?: string }
      | undefined
  )?.code;
const campaign = async () => {
  const dir = copyExample();
  made.push(join(dir, ".."));
  await ok(dir, "setup", "done");
  return dir;
};

describe("set and the header's fields (issue #68)", () => {
  it("refuses name, shown_as, id, at and bardo as fact keys, and adds nothing to the file", {
    timeout: 60_000 * SLOW,
  }, async () => {
    const dir = await campaign();
    const file = join(dir, "npcs/hollis.md");
    const before = readFileSync(file, "utf8");
    for (const key of ["name", "shown_as", "id", "at", "bardo"]) {
      expect(await code(dir, "set", "hollis", `${key}=x`), key).toBe("USAGE");
    }
    expect(readFileSync(file, "utf8")).toBe(before);
    const at = await bardoIn(dir, "set", "hollis", "at=square");
    expect(at.stdout + at.stderr).toContain("bardo move");
    // a fact of that name an older Bardo let in can still be removed
    const planted = before.replace("facts:\n", 'facts:\n  name: "Bob"\n');
    expect(planted).not.toBe(before);
    writeFileSync(file, planted);
    await ok(dir, "check", "--accept");
    await ok(dir, "set", "hollis", "--unset", "name");
    expect(readFileSync(file, "utf8")).not.toContain('name: "Bob"');
    // an ordinary fact still sets, kind among them (the header says bardo: npc)
    await ok(dir, "set", "hollis", "kind=innkeeper");
    expect(readFileSync(file, "utf8")).toContain("kind:");
  });

  it("add and learn --believes refuse them too, whatever the case or the flag", {
    timeout: 60_000 * SLOW,
  }, async () => {
    const dir = await campaign();
    expect(await code(dir, "add", "npc", "Mara", "--fact", "name=Bob")).toBe(
      "USAGE",
    );
    expect(await code(dir, "add", "npc", "Mara", "--secret", "id=x")).toBe(
      "USAGE",
    );
    expect(await code(dir, "set", "hollis", "Name=Bob")).toBe("USAGE");
    expect(await code(dir, "set", "hollis", "--secret", "shown_as=x")).toBe(
      "USAGE",
    );
    expect(await code(dir, "set", "hollis", "name=x", "--gm")).toBe("USAGE");
    expect(
      await code(
        dir,
        "learn",
        "tamsin",
        "Hollis is really Bob",
        "--believes",
        "hollis:name=Bob",
      ),
    ).toBe("USAGE");
    const id = await bardoIn(dir, "set", "hollis", "id=x");
    expect(id.stdout + id.stderr).toContain("An id does not change");
    const name = await bardoIn(dir, "set", "hollis", "name=x");
    expect(name.stdout + name.stderr).toContain("--name");
  });
});
