# Bardo MCP server

Play a tabletop RPG in a chat app, with the AI as your Game Master and no terminal needed. [Bardo](https://bardo.gg) keeps the game fair and keeps a record of every roll and event: it keeps the rules you choose, rolls fair dice, keeps each character's secrets until they learn them and remembers the world, in plain files in a folder of your own. It works with any rulebook. Free and open source (MIT).

An MCP server is a small add-on that lets a chat app use a tool on your computer. This one is the same Bardo as the [`bardo` command](https://github.com/bardo-ttrpg/bardo-cli): it runs that command for every move, so a campaign you start here plays the same in a coding agent, and the other way round.

## Claude Desktop

Download [`bardo.mcpb`](https://github.com/bardo-ttrpg/bardo-cli/releases/latest/download/bardo.mcpb) and open it. Claude Desktop installs it in one click and runs it with its own Node.js, so there's nothing else to install. It asks you for a campaigns folder (`Bardo` in your home folder, unless you pick another). Then ask Claude: "Let's play a tabletop RPG with Bardo."

## Other apps

Any app that runs local MCP servers (Cursor, VS Code, Windsurf, Cline, Zed, Goose, LM Studio and more) can add Bardo in its MCP settings. It needs [Node.js](https://nodejs.org) 22 or newer:

```json
{
  "mcpServers": {
    "bardo": {
      "command": "npx",
      "args": ["-y", "@bardo-ttrpg/mcp"],
      "env": { "BARDO_CAMPAIGNS": "/path/to/your/campaigns" }
    }
  }
}
```

Leave out `env` to keep your campaigns in `Bardo` in your home folder. Each app names and places this settings file its own way; its MCP documentation says where.

## What the AI gets

- **Instructions:** the Game Master's role, Bardo's hard rules, and how to play through the server. The AI reads the rest of the guide from the campaign itself.
- **`campaigns`:** lists the campaigns in your campaigns folder.
- **`bardo`:** runs one Bardo command in one campaign (`["roll", "2d6", "--who", "wren", "--reason", "Wren climbs"]`) and returns what it prints.

## Your files and your secrets

Each campaign is a folder directly inside your campaigns folder. The server never reads or writes a campaign anywhere else. A call that names no campaign (the guide, help) runs where no campaign can be found. (Node keeps its compile cache in the system's temporary folder.)

Your secrets are as safe as with the `bardo` command: the AI sees them only when it asks Bardo for the Game Master's view, and the player views never show them. Many chat apps let you open a tool call and read what it returned, the Game Master's view included: leave those closed if you want no spoilers. The campaign files are yours, and anyone who opens the folder can see everything in them.

## Licence

MIT. The server includes the MCP SDK and the packages it uses; their licences are in `dist/THIRD_PARTY_LICENSES`.
