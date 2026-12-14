### Changed

- **The Claude plugin folder is checked.** The Claude plugin lives in `plugins/bardo/`, the folder to give the Claude directory as the plugin path (Branch empty); `.claude-plugin/marketplace.json` stays at the root and points at it. A test now checks that folder against the directory's limits: file types, size, count, no links or `..` paths, a README of 40 words and a licence.
