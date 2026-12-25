### Fixed

- Releases: a second or third version tag no longer cancels a publish that is waiting, a rerun for a version the MCP Registry already lists goes through, and finishing an older release no longer makes it the latest over a newer one. The release is published under the same lock as the asset uploads.
- Playtest: an agent in the sandbox can no longer rewrite the run's `bardo` shim, which the harness runs outside it.
- Playtest: a leak also printed in a scene or member view, or as a JSON key, is Bardo's; a cell with a Bardo failure stays failed when a later run is unavailable; the handout and solution checks no longer miss what they look for; and a session, clue or atlas the agent never made is the agent's failure.
