# packages/mcp

Bardo as an MCP server, for chat apps without a terminal. The root `AGENTS.md` comes first; this adds what is particular to the server.

- `src/server.ts`: two tools. `campaigns` lists the campaigns in the campaigns folder; `bardo` runs one `bardo` command in one of them. Each call runs the CLI as a child process, one at a time per campaign. The server's instructions reuse the guide's role and hard rules.
- `src/main.ts`: the entry. The campaigns folder is `BARDO_CAMPAIGNS`, else `Bardo` in the home folder.
- `mcpb/`: the Claude Desktop extension's manifest and icon. `pnpm --filter @bardo-ttrpg/mcp run pack:mcpb` builds `bardo.mcpb`.
- It is released with the CLI, on the same version, by `.github/workflows/publish-mcp.yml`, which also publishes `server.json` to the MCP Registry. `test/release.test.ts` fails until the four version fields match.
- Tests: `test/`, after `pnpm build`: `pnpm exec vitest run packages/mcp`.
