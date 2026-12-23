// Run by reply-ids.ts for a synchronous helper: reads a reply on stdin, prints the ids it
// shows by the campaign's own number, and exits 3 when there are any.
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { numberingOf, ownIds, type Replied } from "./reply-ids.ts";

const [dir = "", as = ""] = process.argv.slice(2);
const ran = JSON.parse(readFileSync(0, "utf8")) as Replied;
const numbering = await Effect.runPromise(
  Effect.result(numberingOf(dir, as === "" ? undefined : as)),
);
if (numbering._tag === "Success" && numbering.success !== null) {
  const found = ownIds(
    ran.json ?? { stdout: ran.stdout, stderr: ran.stderr },
    numbering.success,
    ran.json === null ? "stdout" : "json",
  );
  if (found.length > 0) {
    console.log(found.join("\n"));
    process.exitCode = 3;
  }
}
