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
Spotify Desktop Internal APIs (Player, Queue, RootlistAPI, PlaylistAPI, PlaylistMixingAPI, EqualizerAPI, SettingsAPI, MetadataExtensions, GraphQL)
```

- **Zero-build & ultra-lightweight**: Plain Node.js ESM server + single-file zero-dependency Spicetify extension.
- **Native AI DJ Engine (v2.1)**: Combines Spotify's internal 50Hz 3-band waveforms (`lows`/`mids`/`highs`), downbeat grids, Camelot keys, `audio-analysis` pitch/timbre vectors, and millisecond-synced lyrics with Spotify's native C++ dual-deck `PlaylistMixingAPI` — including **zero-dependency PNG 3-band waveform rendering** fed natively to multimodal LLMs (`render_dj_waveform`), **point-by-point custom Volume/EQ/Filter/FX automation curves** & zero-hole drum-switch templates (`hard_drum_swap`, `instant_low_takeover`), exact local beatgrid tempo sync, real `HalvingEnd` loop blocks, and a live 6-band EQ console.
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

## Available Tools (20) + Resource (1)

- **Read (5)**: `get_now_playing`, `get_queue`, `list_playlists_tree` (preserves folders), `get_playlist_tracks` (supports `"liked"`), `search` (`track` / `artist` / `album` / `playlist` / `all`), Resource `spotify://now-playing`
- **Playback & UI Control (4)**: `playback_control` (`play`, `pause`, `toggle_play`, `next`, `previous`, `seek`, `set_volume`, `set_mute`, `set_shuffle`, `set_repeat`, `toggle_like`), `play_uri`, `add_to_queue`, `navigate_to`
- **Playlist Management (3)**: `create_playlist`, `add_tracks_to_playlist`, `remove_tracks_from_playlist` (supports `dryRun` preview and exact `uid` or URI lookup)
- **AI DJ Engine (8)**:
  - `get_track_dj_brief` — Compact (<2 KB) DJ brief: BPM, Camelot key, compatible keys, 3-band waveform energy per section (`intro`, `vocal`, `drum_break`, `drop_peak`, `breakdown`, `outro`), golden cue points, and bar-aligned synced lyrics.
  - `analyze_dj_transition` — Deep dual-track transition planner: Camelot & BPM/half-double-time compatibility, Spotify native beatmatch candidates, local DSP Top-N same-instrument/same-chord anchors (`pitches` + `timbre`), same-groove/drum-break switches, vocal-free mix zones, shared-word Wordplay hooks, and synced lyrics.
  - `render_dj_waveform` — Zero-dependency PNG renderer for Spotify's 50Hz 3-band RGB waveform (blue=lows/kick, orange=mids/vocals, white=highs), beat/downbeat grids, green vocal strips, overlaid Cyan Volume / Gold EQ-Low / Pink Filter automation curves, and automatic Drum-Hole & Vocal-Clash diagnostics — returned natively as an MCP `image/png` block so multimodal LLMs can visually inspect and refine transitions.
  - `preview_dj_transition` — Live dual-deck audition through Spotify's native C++ mixing engine (`play` / `stop` / `status`), supporting local beatgrid-accurate duration & `speedB`, custom beat-snapped cue points, 22 presets, real `HalvingEnd` loop blocks, zero-hole curve templates (`hard_drum_swap`, `hard_drum_swap_end`, `instant_low_takeover`, `clean_cut_echo`), and point-by-point `customCurves` overrides.
  - `set_playlist_mix` — Enable/disable Mixed Playlist mode (`enable` / `disable`) and write, inspect, or jump-play custom per-pair DJ transitions (`set_transition` / `get_transition` / `play_transition`) with full `curveTemplate` & `customCurves` support.
  - `dj_live_switch` — Immediate cue-point drop & switch right now via high-FPS volume curve (`scurve`/`linear`/`exp`) + optional real-time 6-band EQ sweep (`bass_cut` / `low_pass` / `high_pass`), or native `crossfade` mode.
  - `dj_audio_console` — Read/write global Crossfade (`0–12000ms`), Automix, Gapless, and real-time 6-band Equalizer (`60Hz–15kHz`, `-12..+12 dB`) with timed smooth EQ sweeps.
  - `batch_analyze_playlist_dj` — Fast BPM, Camelot key, mixability, and adjacent flow-score scan across an entire playlist (or `"liked"`).

## AI DJ Agent Skill

A ready-to-use Agent Skill encoding the full visual 3-band waveform DJ workflow, cliff-edge bass-swap recipes, Camelot/BPM rules, and Spotify Desktop Tuna stability constraints is included in [`skills/spotify-dj/`](./skills/spotify-dj/SKILL.md).

Copy `skills/spotify-dj` into your agent's global skills folder to activate it across all conversations:
- **Antigravity**: `~/.agents/skills/spotify-dj`
- **Codex**: `~/.codex/skills/spotify-dj`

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
