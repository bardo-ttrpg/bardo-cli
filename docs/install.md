# Install Bardo

Paste this sentence into your coding agent (Claude Code, Codex, OpenCode or any other):

```text
Install Bardo from bardo.gg/start.md and start a new game with me.
```

Your agent reads the steps there, installs Bardo, makes your campaign and starts Session Zero. If it asks to allow a command, choose Allow if you agree. In Claude Code, you can also install the plugin and run `/bardo:new-game`.

## Do it yourself

This page has every way to install Bardo yourself and says how the install scripts work. The short version is in the [README](https://github.com/bardo-ttrpg/bardo-cli#do-it-yourself).

### What you need

- [Node.js](https://nodejs.org/en/download) 22 or newer. The install scripts below bring their own if you don't have it.
- A coding agent that can run commands in a folder, such as Claude Code, Codex, OpenCode, Gemini CLI, Cursor or Copilot.

### The quickest way by hand

Paste one of these into your terminal.

**macOS and Linux:**

```sh
curl -fsSL https://bardo.gg/install.sh | sh
```

**Windows (PowerShell):**

```powershell
irm https://bardo.gg/install.ps1 | iex
```

If you have Node.js 22 or newer, the scripts install Bardo with npm. If npm can't write to its usual folder, the script uses `~/.local` on macOS and Linux, so you don't need `sudo`. If you don't have Node.js, the scripts install Bardo as one program with Node.js inside, from the [latest release](https://github.com/bardo-ttrpg/bardo-cli/releases/latest), and check the download against the release's `SHA256SUMS`. On Windows it goes into `%LOCALAPPDATA%\Programs\bardo`, which is added to your PATH.

### Other ways

```sh
# npm
npm i -g @bardo-ttrpg/cli

# Homebrew (macOS and Linux; brings its own Node.js)
brew install bardo-ttrpg/tap/bardo

# pnpm
pnpm add -g @bardo-ttrpg/cli

# Bun
bun add -g @bardo-ttrpg/cli

# Try it without installing
npx @bardo-ttrpg/cli --help
```

However you install it, the command is `bardo`.

You can also download Bardo as one program from the [releases page](https://github.com/bardo-ttrpg/bardo-cli/releases): `bardo-linux-x64.tar.gz`, `bardo-linux-arm64.tar.gz`, `bardo-darwin-arm64.tar.gz`, `bardo-darwin-x64.tar.gz` and `bardo-win32-x64.zip`. Each is about 50 MB, most of it Node.js.
