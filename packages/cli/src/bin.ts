import module from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";

// Node's default is in the temp folder, which other users of the machine may share.
module.enableCompileCache?.(join(homedir(), ".cache", "bardo"));
await import("./main.ts");
