import module from "node:module";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

// Node's default is in the temp folder, which other users of the machine may share.
// An empty HOME would put the cache in the current folder.
// homedir() throws on Windows when no home folder is set: run without a cache.
try {
  const home = homedir();
  if (isAbsolute(home))
    module.enableCompileCache?.(join(home, ".cache", "bardo"));
} catch {}
await import("./main.ts");
