### Fixed

- The Publish MCP workflow can be run by hand for an existing version tag (`gh workflow run publish-mcp.yml --ref main -f tag=v1.2.0`) to finish a release that stopped part way. It skips the npm publish when the version is already there, waits up to 15 minutes for npm to serve it before the MCP Registry is asked, and retries the Registry publish for 10 minutes.
- The Standalone workflow can be run by hand for an existing version tag the same way (`gh workflow run standalone.yml --ref main -f tag=v1.2.0`), and the release job downloads the five programs outside the checkout, so the repository's own `assets/` folder no longer breaks its count of them.
