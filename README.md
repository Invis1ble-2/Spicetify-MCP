<p align="center">
  <img src="./assets/icon.svg" width="64" height="64" alt="Spicetify MCP icon" />
</p>

# Spicetify MCP

Lightweight MCP server bridging AI agents (Antigravity, Codex, Cursor, Claude Desktop) directly to Spotify Desktop via Spicetify internal APIs — **no Spotify Developer App, no OAuth, and no public Web API rate-limit walls**.

## Architecture

```text
AI Agent (Antigravity / Codex / Cursor / Claude Desktop)
  ↕ MCP (stdio)
Local Bridge Server (Node.js ESM, 2 deps: @modelcontextprotocol/sdk + ws)
  ↕ ws://127.0.0.1:29487 (local random token + Origin allowlist)
Spicetify Extension (extension/spicetify-mcp.js, single file, zero deps)
  ↕
Spotify Desktop Internal APIs (Player, Queue, RootlistAPI, PlaylistAPI, LibraryAPI, History, GraphQL)
```

- **Zero-build & ultra-lightweight**: Plain Node.js ESM server + single-file zero-dependency Spicetify extension.
- **Multi-agent ready**: Multiple MCP clients can run simultaneously; the first process owns `ws://127.0.0.1:<port>` and additional instances automatically relay over local `http://127.0.0.1:<port>/rpc`.
- **In-app status & port UI**: Click **Spicetify MCP** in the Spotify profile menu to inspect live connection status, view `Connect IP` / `Port`, copy the WebSocket endpoint, or customize the port.
- **Self-healing search**: Extracts current GraphQL `sha256Hash` values directly from local Spotify `xpui-routes-search.js` at startup, with `CosmosAsync` fallback.

## Quick Start

### Option 1: One-command CLI install (recommended)

```bash
git clone https://github.com/Invis1ble-2/Spicetify-MCP.git
cd Spicetify-MCP
npm install
node cli.mjs install   # Installs spicetify-mcp.js (with local token) & runs spicetify apply
node cli.mjs doctor    # Checks setup & live Spotify Desktop connection
```

### Option 2: Spicetify Marketplace install

1. Install **Spicetify MCP** directly from the **Extensions** tab in Spicetify Marketplace.
2. Clone this repo and run `npm install` (no need to copy tokens — Marketplace connections are authenticated via Spotify Desktop's browser-enforced `Origin`).
3. Add the MCP server entry below to your AI client.

### MCP Client Config (Antigravity / Cursor / Claude Desktop)

```json
{
  "mcpServers": {
    "spicetify-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/Spicetify-MCP/server/index.mjs"]
    }
  }
}
```

### Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.spicetify-mcp]
command = "node"
args = ["/absolute/path/to/Spicetify-MCP/server/index.mjs"]
```

## Available Tools (12) + Resource (1)

- **Read**: `get_now_playing`, `get_queue`, `list_playlists_tree` (preserves folders), `get_playlist_tracks` (supports `"liked"`), `search` (`track` / `artist` / `album` / `playlist` / `all`), Resource `spotify://now-playing`
- **Control**: `playback_control` (`play`, `pause`, `toggle_play`, `next`, `previous`, `seek`, `set_volume`, `set_mute`, `set_shuffle`, `set_repeat`, `toggle_like`), `play_uri`, `add_to_queue`, `navigate_to`
- **Playlist Management**: `create_playlist`, `add_tracks_to_playlist`, `remove_tracks_from_playlist` (supports `dryRun` preview and exact `uid` or URI lookup)

## CLI Commands

```bash
node cli.mjs install [--no-apply]   # Install extension & apply Spicetify
node cli.mjs uninstall [--no-apply] # Remove extension & apply Spicetify
node cli.mjs set-port <1024-65535>  # Change local bridge port
node cli.mjs doctor                 # Diagnose setup & live Spotify connection
node cli.mjs config                 # Print MCP client JSON snippet
```

## Security

- Binds strictly to `127.0.0.1`.
- Enforces `Origin` allowlisting (`https://xpui.app.spotify.com` / `spotify:`) on WebSocket upgrades to block cross-site WebSocket hijacking (CSWSH) from any browser tab.
- Generates a per-machine random token in `~/.spicetify-mcp/config.json` (`0600`) that protects local `/rpc` and `/health` endpoints automatically across multi-agent instances.
- Installing via `node cli.mjs install` also injects the local token into the extension automatically; direct Marketplace installs connect seamlessly via Spotify's enforced `Origin`. Set `SPICETIFY_MCP_REQUIRE_TOKEN=1` to strictly require a token on WebSocket upgrades as well.
