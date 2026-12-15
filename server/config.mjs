import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PORT = 29487;
export const DEFAULT_HOST = '127.0.0.1';
export const CONFIG_DIR = path.join(os.homedir(), '.spicetify-mcp');
export const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export function loadOrCreateConfig() {
  let saved = {};
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    }
  } catch {
    saved = {};
  }

  let dirty = false;
  if (!saved.token || typeof saved.token !== 'string' || saved.token.length < 16) {
    saved.token = crypto.randomBytes(24).toString('hex');
    dirty = true;
  }
  if (!saved.port || typeof saved.port !== 'number') {
    saved.port = DEFAULT_PORT;
    dirty = true;
  }

  if (dirty) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(saved, null, 2) + '\n', { mode: 0o600 });
  }

  const port = Number(process.env.SPICETIFY_MCP_PORT) || saved.port || DEFAULT_PORT;
  const token = process.env.SPICETIFY_MCP_TOKEN || saved.token;

  return {
    host: DEFAULT_HOST,
    port,
    token,
    configFile: CONFIG_FILE,
  };
}

export function savePort(port) {
  const num = Number(port);
  if (!Number.isInteger(num) || num < 1024 || num > 65535) {
    throw new Error('Port must be an integer between 1024 and 65535');
  }
  const current = loadOrCreateConfig();
  const next = { token: current.token, port: num };
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  return { ...current, port: num };
}

export function detectSpotifyXpuiDir() {
  if (process.env.SPOTIFY_XPUI_DIR && fs.existsSync(process.env.SPOTIFY_XPUI_DIR)) {
    return process.env.SPOTIFY_XPUI_DIR;
  }

  const candidates = [];
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    candidates.push(path.join(appData, 'Spotify', 'Apps', 'xpui'));
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(path.join(localAppData, 'Spotify', 'Apps', 'xpui'));
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Spotify.app/Contents/Resources/Apps/xpui');
    candidates.push(path.join(os.homedir(), 'Applications', 'Spotify.app', 'Contents', 'Resources', 'Apps', 'xpui'));
  } else {
    candidates.push('/usr/share/spotify/Apps/xpui');
    candidates.push('/opt/spotify/Apps/xpui');
    candidates.push(path.join(os.homedir(), '.local', 'share', 'spotify', 'Apps', 'xpui'));
  }

  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

export function detectSpicetifyExtensionsDir() {
  if (process.env.SPICETIFY_EXTENSIONS_DIR) {
    return process.env.SPICETIFY_EXTENSIONS_DIR;
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'spicetify', 'Extensions');
  }
  const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdgConfig, 'spicetify', 'Extensions');
}
