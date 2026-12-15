import fs from 'node:fs';
import path from 'node:path';
import { detectSpotifyXpuiDir } from './config.mjs';

const TARGET_QUERIES = new Set([
  'searchDesktop',
  'searchTracks',
  'searchArtists',
  'searchAlbums',
  'searchPlaylists',
  'searchModalResults',
]);

// Matches both Spicetify-injected Definitions["name"]=new x("name","query","<64-hex>")
// and generic persisted query constructors in Spotify XPUI bundles.
const DEF_REGEX =
  /["']([A-Za-z0-9_]+)["']\s*,\s*["'](query|mutation)["']\s*,\s*["']([0-9a-f]{64})["']/g;

/**
 * Extracts current Spotify client GraphQL persisted query hashes directly from local XPUI chunks.
 * This keeps search working even before the user opens the Search page (lazy route chunk)
 * and automatically adapts when Spotify updates and rotates query hashes.
 */
export function loadSearchGraphQLHashes(xpuiDir = detectSpotifyXpuiDir()) {
  const hashes = {};
  if (!xpuiDir || !fs.existsSync(xpuiDir)) {
    return hashes;
  }

  const candidateFiles = ['xpui-routes-search.js', 'xpui-root-dialogs.js'];
  for (const file of candidateFiles) {
    const fullPath = path.join(xpuiDir, file);
    if (!fs.existsSync(fullPath)) continue;
    try {
      const content = fs.readFileSync(fullPath, 'utf8');
      DEF_REGEX.lastIndex = 0;
      let match;
      while ((match = DEF_REGEX.exec(content)) !== null) {
        const [, name, operation, sha256Hash] = match;
        if (TARGET_QUERIES.has(name) && !hashes[name]) {
          hashes[name] = { name, operation, sha256Hash };
        }
      }
    } catch {
      // Ignore unreadable chunk and continue with remaining files
    }
  }

  return hashes;
}
