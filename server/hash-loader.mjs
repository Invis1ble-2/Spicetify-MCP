import fs from 'node:fs';
import path from 'node:path';
import { detectSpotifyXpuiDir } from './config.mjs';

const TARGET_QUERIES = new Set([
  // Search
  'searchDesktop',
  'searchTracks',
  'searchArtists',
  'searchAlbums',
  'searchPlaylists',
  'searchModalResults',
  // Entity, Discovery, Credits, Taste & Feed (v0.3)
  'getTrack',
  'getAlbum',
  'queryAlbumTracks',
  'queryArtistOverview',
  'queryArtistRelated',
  'queryArtistDiscographyAll',
  'queryTrackCreditsGroupedModal',
  'internalLinkRecommenderTrack',
  'similarAlbumsBasedOnThisTrack',
  'userTopContent',
  'queryWhatsNewFeed',
]);

// Priority chunks first (covers 95%+ of queries in <100ms), then scan remaining .js chunks only for any missing hashes
const PRIORITY_FILES = [
  'xpui-modules.js',
  'xpui-routes-search.js',
  'xpui-routes-artist.js',
  'xpui-routes-track-v2.js',
  'xpui-routes-profile.js',
  'xpui-root-dialogs.js',
];

// Matches both Spicetify-injected Definitions["name"]=new x("name","query","<64-hex>")
// and generic persisted query constructors in Spotify XPUI bundles.
const DEF_REGEX =
  /["']([A-Za-z0-9_]+)["']\s*,\s*["'](query|mutation)["']\s*,\s*["']([0-9a-f]{64})["']/g;

function scanFileForHashes(fullPath, hashes) {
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
    // Ignore unreadable chunk and continue
  }
}

/**
 * Extracts current Spotify client GraphQL persisted query hashes directly from local XPUI chunks.
 * Keeps search, recommendations, credits, artist/album, and taste queries working even before
 * lazy routes load and automatically self-heals across Spotify updates.
 */
export function loadGraphQLHashes(xpuiDir = detectSpotifyXpuiDir()) {
  const hashes = {};
  if (!xpuiDir || !fs.existsSync(xpuiDir)) {
    return hashes;
  }

  const visited = new Set();
  for (const file of PRIORITY_FILES) {
    const fullPath = path.join(xpuiDir, file);
    if (!fs.existsSync(fullPath)) continue;
    visited.add(file);
    scanFileForHashes(fullPath, hashes);
    if (Object.keys(hashes).length >= TARGET_QUERIES.size) return hashes;
  }

  // Fallback scan of remaining numbered/route chunks (e.g. 5667.js for queryArtistOverview)
  try {
    const entries = fs.readdirSync(xpuiDir);
    for (const file of entries) {
      if (!file.endsWith('.js') || visited.has(file)) continue;
      scanFileForHashes(path.join(xpuiDir, file), hashes);
      if (Object.keys(hashes).length >= TARGET_QUERIES.size) break;
    }
  } catch {
    // Ignore directory read errors
  }

  return hashes;
}

// Backwards-compatible alias
export const loadSearchGraphQLHashes = loadGraphQLHashes;
