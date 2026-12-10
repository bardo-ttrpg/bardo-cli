### Fixed

- **The Claude plugin lives in its own folder, `plugins/bardo`, so the Claude directory can take it.** Its validator scans the whole folder it is given, and the repository root holds scripts, a lockfile and agent files it refuses. `.claude-plugin/plugin.json` moved there with the icon, a README, the licence and a second generated copy of the skill, which points at the README for the install instead of showing the install command. `/plugin install bardo --marketplace bardo-ttrpg/bardo-cli` works as before; the other agents' manifests and the npm package are unchanged.
