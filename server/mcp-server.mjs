import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

function okResult(data) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function errResult(err) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ error: message }, null, 2),
      },
    ],
  };
}

export function createSpicetifyMcpServer(bridge) {
  const server = new McpServer({
    name: 'spicetify-mcp',
    version: '0.1.0',
  });

  const invoke = async (method, params = {}, timeoutMs) => {
    try {
      const result = await bridge.call(method, params, timeoutMs);
      return okResult(result);
    } catch (err) {
      return errResult(err);
    }
  };

  // --- Resource: current playback state ---
  server.resource(
    'now-playing',
    'spotify://now-playing',
    {
      description: 'Current Spotify playback state, active track, volume, repeat/shuffle, device, and active UI route.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const data = await bridge.call('get_now_playing', {});
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(data, null, 2),
          },
        ],
      };
    }
  );

  // =========================================================
  // 1. Read-Only Tools (5)
  // =========================================================

  server.tool(
    'get_now_playing',
    'Get current Spotify playback state: track info, progress/duration, context URI, volume, mute, shuffle, repeat, liked status, active device, and current Spotify UI route.',
    {},
    async () => invoke('get_now_playing')
  );

  server.tool(
    'get_queue',
    'Get the current Spotify playback queue, distinguishing manually queued tracks from context tracks, plus recently played previous tracks.',
    {
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(30)
        .describe('Maximum number of upcoming tracks to return (default 30, max 100).'),
      includePrevious: z
        .boolean()
        .default(false)
        .describe('Whether to include recently played previous tracks in the queue snapshot.'),
    },
    async ({ limit, includePrevious }) => invoke('get_queue', { limit, includePrevious })
  );

  server.tool(
    'list_playlists_tree',
    'List the user’s Spotify library playlists preserving full folder hierarchy (folders + playlists via RootlistAPI).',
    {
      includeLikedCount: z
        .boolean()
        .default(true)
        .describe('Whether to also include the total count of Liked Songs.'),
      maxDepth: z
        .number()
        .int()
        .min(1)
        .max(20)
        .default(10)
        .describe('Maximum folder nesting depth to traverse.'),
    },
    async ({ includeLikedCount, maxDepth }) =>
      invoke('list_playlists_tree', { includeLikedCount, maxDepth })
  );

  server.tool(
    'get_playlist_tracks',
    'Get tracks inside a Spotify playlist (paginated) or Liked Songs (pass playlistUri="liked"). Returns each track’s uri and uid (row ID needed for exact removal).',
    {
      playlistUri: z
        .string()
        .min(1)
        .describe('Playlist URI (e.g. "spotify:playlist:...") or "liked" for Liked Songs.'),
      offset: z.number().int().min(0).default(0).describe('Starting track index (default 0).'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .default(50)
        .describe('Number of tracks to return per page (default 50, max 200).'),
    },
    async ({ playlistUri, offset, limit }) =>
      invoke('get_playlist_tracks', { playlistUri, offset, limit })
  );

  server.tool(
    'search',
    'Search Spotify catalog via desktop client internal GraphQL API for tracks, artists, albums, playlists, or all categories at once.',
    {
      query: z.string().min(1).describe('Search query string.'),
      type: z
        .enum(['track', 'artist', 'album', 'playlist', 'all'])
        .default('track')
        .describe('Entity type to search for (default "track"). Use "all" for combined desktop search.'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(10)
        .describe('Maximum results per category (default 10, max 50).'),
      offset: z.number().int().min(0).default(0).describe('Pagination offset (default 0).'),
    },
    async ({ query, type, limit, offset }) => invoke('search', { query, type, limit, offset })
  );

  // =========================================================
  // 2. Playback & Client Control Tools (4)
  // =========================================================

  server.tool(
    'playback_control',
    'Control Spotify desktop playback: play, pause, toggle_play, next, previous, seek, set_volume, set_mute, set_shuffle, set_repeat, or toggle_like.',
    {
      action: z
        .enum([
          'play',
          'pause',
          'toggle_play',
          'next',
          'previous',
          'seek',
          'set_volume',
          'set_mute',
          'set_shuffle',
          'set_repeat',
          'toggle_like',
        ])
        .describe('Playback action to perform.'),
      positionMs: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('Target position in milliseconds (required when action="seek").'),
      volume: z
        .number()
        .min(0)
        .max(1)
        .optional()
        .describe('Volume level from 0.0 to 1.0 (required when action="set_volume").'),
      mute: z
        .boolean()
        .optional()
        .describe('Mute state true/false (required when action="set_mute").'),
      shuffle: z
        .boolean()
        .optional()
        .describe('Shuffle state true/false (required when action="set_shuffle").'),
      repeat: z
        .enum(['off', 'context', 'track'])
        .optional()
        .describe('Repeat mode (required when action="set_repeat").'),
    },
    async (params) => invoke('playback_control', params)
  );

  server.tool(
    'play_uri',
    'Immediately start playing a Spotify track, album, playlist, artist, or episode URI on the desktop client.',
    {
      uri: z.string().min(1).describe('Spotify URI to play (e.g. "spotify:track:...", "spotify:playlist:...").'),
      contextUri: z
        .string()
        .optional()
        .describe('Optional parent context URI (e.g. playlist/album URI) when playing a specific track inside it.'),
    },
    async ({ uri, contextUri }) => invoke('play_uri', { uri, contextUri })
  );

  server.tool(
    'add_to_queue',
    'Add one or more Spotify track/episode URIs to the prioritized "Next in Queue" list.',
    {
      uris: z
        .array(z.string().min(1))
        .min(1)
        .max(50)
        .describe('Array of Spotify track or episode URIs to enqueue.'),
    },
    async ({ uris }) => invoke('add_to_queue', { uris })
  );

  server.tool(
    'navigate_to',
    'Navigate the Spotify Desktop window UI to any Spotify URI (track, album, artist, playlist, search) or internal route path (e.g. "/queue", "/collection/tracks").',
    {
      target: z
        .string()
        .min(1)
        .describe('Spotify URI (e.g. "spotify:artist:...", "spotify:search:lofi") or route path starting with "/".'),
    },
    async ({ target }) => invoke('navigate_to', { target })
  );

  // =========================================================
  // 3. Playlist Management Tools (3)
  // =========================================================

  server.tool(
    'create_playlist',
    'Create a new Spotify playlist via local RootlistAPI (fast local sync). Optionally place it inside a folder and pre-populate tracks in one call.',
    {
      name: z.string().min(1).max(200).describe('Name of the new playlist.'),
      folderUri: z
        .string()
        .optional()
        .describe('Optional parent folder URI from list_playlists_tree to place the playlist inside.'),
      trackUris: z
        .array(z.string().min(1))
        .max(500)
        .optional()
        .describe('Optional initial list of track URIs to add immediately after creation.'),
    },
    async ({ name, folderUri, trackUris }) =>
      invoke('create_playlist', { name, folderUri, trackUris }, 30000)
  );

  server.tool(
    'add_tracks_to_playlist',
    'Add one or more track URIs to a Spotify playlist using local PlaylistAPI (automatically chunked in batches of 100).',
    {
      playlistUri: z.string().min(1).describe('Target playlist URI (e.g. "spotify:playlist:...").'),
      trackUris: z
        .array(z.string().min(1))
        .min(1)
        .max(1000)
        .describe('Track/episode URIs to add.'),
      position: z
        .enum(['end', 'start'])
        .default('end')
        .describe('Insert position: "end" (default) or "start".'),
    },
    async ({ playlistUri, trackUris, position }) =>
      invoke('add_tracks_to_playlist', { playlistUri, trackUris, position }, 30000)
  );

  server.tool(
    'remove_tracks_from_playlist',
    'Remove tracks from a Spotify playlist via local PlaylistAPI. Accepts exact {uri, uid} items (from get_playlist_tracks) OR plain trackUris (auto-resolves uids). Supports dryRun preview.',
    {
      playlistUri: z.string().min(1).describe('Target playlist URI (e.g. "spotify:playlist:...").'),
      items: z
        .array(
          z.object({
            uri: z.string().min(1),
            uid: z.string().min(1),
          })
        )
        .optional()
        .describe('Exact track items with uri + uid (preferred for playlists with duplicate tracks).'),
      trackUris: z
        .array(z.string().min(1))
        .optional()
        .describe('Plain track URIs to remove if uids are not known.'),
      removeAllDuplicates: z
        .boolean()
        .default(false)
        .describe('When using trackUris, remove all occurrences of each URI (true) or only the first match (false).'),
      dryRun: z
        .boolean()
        .default(false)
        .describe('If true, return the exact tracks that would be removed without modifying the playlist.'),
    },
    async ({ playlistUri, items, trackUris, removeAllDuplicates, dryRun }) => {
      if ((!items || items.length === 0) && (!trackUris || trackUris.length === 0)) {
        return errResult('Must provide either "items" ([{ uri, uid }]) or "trackUris" ([uri, ...]).');
      }
      return invoke(
        'remove_tracks_from_playlist',
        { playlistUri, items, trackUris, removeAllDuplicates, dryRun },
        30000
      );
    }
  );

  return server;
}
