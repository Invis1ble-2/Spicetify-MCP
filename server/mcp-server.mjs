import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  analyzeDjTransition,
  analyzePlaylistDjArc,
  buildTrackDjBrief,
  DJ_EQ_STYLES,
  DJ_FILTER_FX_STYLES,
  DJ_LOOPING_STYLES,
  DJ_PRESETS,
  DJ_TAIL_FX_STYLES,
  DJ_VOLUME_STYLES,
  extractBeatGrid,
  formatNativeTransitionSummary,
  resolveStyleId,
  snapMsToBeatGrid,
} from './dj-analyzer.mjs';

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
    version: '0.2.0',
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

  // =========================================================
  // 4. AI DJ Analysis, Native Dual-Deck Mixing & Live Console (7)
  // =========================================================

  const styleValueSchema = z.union([z.string().min(1), z.number().int()]).optional();

  async function resolveRecipeRpcParams(params) {
    const resolved = { ...params };
    if (params.preset !== undefined) {
      resolved.presetId = resolveStyleId(DJ_PRESETS, params.preset);
    }
    if (params.volumeStyle !== undefined) {
      resolved.volumeStyleId = resolveStyleId(DJ_VOLUME_STYLES, params.volumeStyle);
    }
    if (params.eqStyle !== undefined) {
      resolved.eqStyleId = resolveStyleId(DJ_EQ_STYLES, params.eqStyle);
    }
    if (params.filterFxStyle !== undefined) {
      resolved.filterFxStyleId = resolveStyleId(DJ_FILTER_FX_STYLES, params.filterFxStyle);
    }
    if (params.tailFxStyle !== undefined) {
      resolved.fxStyleId = resolveStyleId(DJ_TAIL_FX_STYLES, params.tailFxStyle);
    }
    if (params.loopingStyle !== undefined) {
      resolved.loopingStyleId = resolveStyleId(DJ_LOOPING_STYLES, params.loopingStyle);
    }

    const snapInfo = {};
    if (params.snapToBeat !== false && (params.startAMs !== undefined || params.startBMs !== undefined)) {
      const fetches = [];
      if (params.startAMs !== undefined && params.trackAUri) {
        fetches.push(
          bridge
            .call(
              'dj_fetch_track_raw',
              { uri: params.trackAUri, includeAudioAnalysis: false, includeLyrics: false, includeWaveform: false },
              15000
            )
            .then((raw) => {
              const snap = snapMsToBeatGrid(params.startAMs, extractBeatGrid(raw), {
                preferDownbeat: Boolean(params.preferDownbeat),
              });
              resolved.startAMs = snap.snappedMs;
              snapInfo.trackA = snap;
            })
            .catch(() => {})
        );
      }
      if (params.startBMs !== undefined && params.trackBUri) {
        fetches.push(
          bridge
            .call(
              'dj_fetch_track_raw',
              { uri: params.trackBUri, includeAudioAnalysis: false, includeLyrics: false, includeWaveform: false },
              15000
            )
            .then((raw) => {
              const snap = snapMsToBeatGrid(params.startBMs, extractBeatGrid(raw), {
                preferDownbeat: Boolean(params.preferDownbeat),
              });
              resolved.startBMs = snap.snappedMs;
              snapInfo.trackB = snap;
            })
            .catch(() => {})
        );
      }
      await Promise.all(fetches);
    }

    return { resolved, snapInfo };
  }

  server.tool(
    'get_track_dj_brief',
    'Get a compact (<2KB) AI DJ intelligence brief for a Spotify track (defaults to currently playing track): BPM, Camelot harmonic key, compatible keys, mixability, section map aggregated with 3-band waveform energy (low/mid/high), auto-labeled cue points (intro, vocal, drum_break, drop_peak, breakdown, outro), and bar-aligned synced lyrics for Wordplay planning.',
    {
      uri: z
        .string()
        .optional()
        .describe('Spotify track URI (e.g. "spotify:track:..."). Omit to analyze the currently playing track.'),
      includeLyrics: z
        .boolean()
        .default(true)
        .describe('Include millisecond-synced lyrics aligned with bar numbers for Wordplay and vocal-clash detection.'),
      maxLyricLines: z
        .number()
        .int()
        .min(10)
        .max(300)
        .default(120)
        .describe('Maximum number of synced lyric lines to include (default 120).'),
    },
    async ({ uri, includeLyrics, maxLyricLines }) => {
      try {
        const raw = await bridge.call(
          'dj_fetch_track_raw',
          { uri, includeAudioAnalysis: true, includeLyrics, includeWaveform: true },
          25000
        );
        return okResult(buildTrackDjBrief(raw, { includeLyrics, maxLyricLines }));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.tool(
    'analyze_dj_transition',
    'Deeply analyze how to mix Track A into Track B like a real DJ. Combines Spotify native beatmatch candidates (with exact speed shift ratio) and local DSP feature matching across 4-bar windows: harmonic Camelot & BPM/double-time score, Top same-instrument/same-chord timbre+pitch anchors, Top same-groove/drum-break switch windows, vocal-free clean mix zones, shared-word Wordplay hooks, synced lyrics, and the full native DJ style catalog.',
    {
      trackAUri: z.string().min(1).describe('Outgoing track URI (Track A, "spotify:track:...").'),
      trackBUri: z.string().min(1).describe('Incoming track URI (Track B, "spotify:track:...").'),
      includeLyrics: z
        .boolean()
        .default(true)
        .describe('Include bar-aligned synced lyrics for both tracks to design Wordplay transitions.'),
      topMatches: z
        .number()
        .int()
        .min(1)
        .max(10)
        .default(5)
        .describe('Number of top DSP switch anchors per category to return (default 5).'),
    },
    async ({ trackAUri, trackBUri, includeLyrics, topMatches }) => {
      try {
        const [rawA, rawB, nativeCandidates] = await Promise.all([
          bridge.call(
            'dj_fetch_track_raw',
            { uri: trackAUri, includeAudioAnalysis: true, includeLyrics, includeWaveform: true },
            25000
          ),
          bridge.call(
            'dj_fetch_track_raw',
            { uri: trackBUri, includeAudioAnalysis: true, includeLyrics, includeWaveform: true },
            25000
          ),
          bridge.call('dj_get_native_transition_candidates', { trackAUri, trackBUri }, 20000).catch(() => null),
        ]);
        return okResult(analyzeDjTransition(rawA, rawB, nativeCandidates, { includeLyrics, topMatches }));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.tool(
    'preview_dj_transition',
    'Audition a true dual-deck beatmatched transition live through Spotify’s native C++ mixing engine (without modifying any playlist). Supports Spotify auto/long transitions OR fully custom cue points (startAMs/startBMs, beat-snapped), durationBars/durationMs, beatmatch toggle, and native presets/EQ/Filter FX/Echo/Reverb/Looping (including HalvingEnd 4->2->1->1/2 beat build-up). Use action="stop" to restore prior playback.',
    {
      action: z
        .enum(['play', 'stop', 'status'])
        .default('play')
        .describe('Action: "play" to start preview, "stop" to stop and restore playback, "status" to inspect progress.'),
      trackAUri: z.string().optional().describe('Outgoing track URI (required when action="play").'),
      trackBUri: z.string().optional().describe('Incoming track URI (required when action="play").'),
      contextUri: z.string().optional().describe('Optional playlist/context URI for preview context.'),
      mode: z
        .enum(['auto', 'long'])
        .default('auto')
        .describe('Baseline Spotify transition: "auto" (standard) or "long" (extended beatmatched blend).'),
      startAMs: z.number().int().min(0).optional().describe('Custom overlap start in Track A (ms).'),
      startBMs: z.number().int().min(0).optional().describe('Custom overlap entry in Track B (ms).'),
      snapToBeat: z
        .boolean()
        .default(true)
        .describe('Automatically snap custom startAMs/startBMs to the nearest beat grid point (default true).'),
      preferDownbeat: z
        .boolean()
        .default(false)
        .describe('When snapping, prefer bar downbeats (beat 1) instead of any beat.'),
      durationBars: z
        .number()
        .int()
        .min(1)
        .max(32)
        .optional()
        .describe('Custom overlap length in bars (e.g. 2, 4, 8, 16).'),
      durationMs: z
        .number()
        .int()
        .min(500)
        .max(35000)
        .optional()
        .describe('Custom overlap length in milliseconds (500..35000).'),
      beatmatch: z
        .boolean()
        .optional()
        .describe('Force beatmatch tempo sync on (true) or off (false). Omit for Spotify auto.'),
      preset: styleValueSchema.describe(
        'Native DJ preset name (e.g. "BassSwap", "EqSwap", "EchoCut", "ReverbRiserCut", "BassSwapFilterIn", "SimpleCut", "Dissolve", "Surge", "Afterglow").'
      ),
      volumeStyle: styleValueSchema.describe(
        'Optional volume curve override (e.g. "CrossShape", "Crossfade", "FullOverlap", "Cut", "SlowInSlowOut", "FastInAtStartSlowOut").'
      ),
      eqStyle: styleValueSchema.describe(
        'Optional 3-band EQ override (e.g. "BassSwap", "BassSwapAtEnd", "BassCuts", "EqSwap", "MidSwap", "HiSwap", "NoBass").'
      ),
      filterFxStyle: styleValueSchema.describe(
        'Optional Filter/FX override (e.g. "Echo", "Reverb", "Riser", "FilterIn", "FilterOut", "LowPassFilterIn", "LowPassFilterOut", "FilterInLowPassFilterOut", "NoiseOutEnd").'
      ),
      tailFxStyle: styleValueSchema.describe(
        'Optional Echo/Reverb tail override (e.g. "ReverbOutEnd", "EchoHalfOutEnd", "Echo1CutEnd", "Delay3QOutEnd").'
      ),
      loopingStyle: styleValueSchema.describe(
        'Optional outgoing loop style (e.g. "OneBeat", "TwoBeat", "FourBeat", "EightBeat", "SixteenBeat", "HalvingEnd").'
      ),
    },
    async (params) => {
      try {
        if (params.action !== 'play') {
          return okResult(await bridge.call('dj_preview_transition', { action: params.action }, 15000));
        }
        const { resolved, snapInfo } = await resolveRecipeRpcParams(params);
        const res = await bridge.call('dj_preview_transition', resolved, 25000);
        return okResult({
          ...res,
          beatSnap: Object.keys(snapInfo).length ? snapInfo : undefined,
          summary: formatNativeTransitionSummary(res.recipe),
        });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.tool(
    'set_playlist_mix',
    'Control Spotify native Mixed Playlist mode and program custom dual-deck DJ transitions between adjacent tracks in a playlist (great for building full AI Mixtapes or a continuous Live AI DJ Session playlist). Actions: "enable", "disable", "set_transition", "get_transition", "play_transition".',
    {
      playlistUri: z.string().min(1).describe('Target playlist URI (e.g. "spotify:playlist:...").'),
      action: z
        .enum(['enable', 'disable', 'set_transition', 'get_transition', 'play_transition'])
        .describe('Mix action to perform on the playlist.'),
      itemUid: z
        .string()
        .optional()
        .describe('Row UID of Track A inside the playlist (from get_playlist_tracks / batch_analyze_playlist_dj).'),
      trackAUri: z.string().optional().describe('URI of Track A (used to auto-resolve itemUid if omitted).'),
      trackBUri: z.string().optional().describe('URI of Track B (adjacent next track).'),
      mode: z
        .enum(['auto', 'long', 'reset_auto'])
        .default('auto')
        .describe('For set_transition: "auto", "long", or "reset_auto" to clear custom transition back to Spotify auto.'),
      startAMs: z.number().int().min(0).optional().describe('Custom overlap start in Track A (ms).'),
      startBMs: z.number().int().min(0).optional().describe('Custom overlap entry in Track B (ms).'),
      snapToBeat: z.boolean().default(true).describe('Snap custom startAMs/startBMs to nearest beat (default true).'),
      preferDownbeat: z.boolean().default(false).describe('Prefer bar downbeats when snapping.'),
      durationBars: z.number().int().min(1).max(32).optional().describe('Custom overlap length in bars.'),
      durationMs: z.number().int().min(500).max(35000).optional().describe('Custom overlap length in ms (500..35000).'),
      beatmatch: z.boolean().optional().describe('Force beatmatch on (true) or off (false).'),
      preset: styleValueSchema.describe('Native DJ preset name (e.g. "BassSwap", "EchoCut", "ReverbRiserCut", "Dissolve").'),
      volumeStyle: styleValueSchema.describe('Optional volume curve override.'),
      eqStyle: styleValueSchema.describe('Optional 3-band EQ override.'),
      filterFxStyle: styleValueSchema.describe('Optional Filter/FX override.'),
      tailFxStyle: styleValueSchema.describe('Optional Echo/Reverb tail override.'),
      loopingStyle: styleValueSchema.describe('Optional looping style (e.g. "FourBeat", "HalvingEnd").'),
    },
    async (params) => {
      try {
        if (params.action === 'enable' || params.action === 'disable' || params.action === 'get_transition' || params.action === 'play_transition') {
          const res = await bridge.call('dj_set_playlist_mix', params, 25000);
          if (res.transition) {
            return okResult({ ...res, summary: formatNativeTransitionSummary(res.transition) });
          }
          return okResult(res);
        }
        const { resolved, snapInfo } = await resolveRecipeRpcParams(params);
        const res = await bridge.call('dj_set_playlist_mix', resolved, 25000);
        return okResult({
          ...res,
          beatSnap: Object.keys(snapInfo).length ? snapInfo : undefined,
          summary: res.recipe ? formatNativeTransitionSummary(res.recipe) : undefined,
        });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.tool(
    'dj_live_switch',
    'Immediately switch playback right now with DJ-style smoothing and optional cue-point drop (e.g. drop straight into a chorus/Wordplay hook). Mode "smooth_fade" executes a millisecond-precision volume ramp + optional real-time 6-band EQ sweep (bass_cut/low_pass/high_pass), jumps to startAtMs, and smoothly fades back in while safely restoring original volume & EQ. Mode "crossfade" triggers Spotify native crossfade.',
    {
      targetUri: z.string().min(1).describe('Spotify track URI to switch to.'),
      contextUri: z.string().optional().describe('Optional playlist/album context URI to play within.'),
      mode: z
        .enum(['smooth_fade', 'crossfade'])
        .default('smooth_fade')
        .describe('"smooth_fade" (exact cue drop + curve + EQ sweep) or "crossfade" (native Spotify crossfade).'),
      startAtMs: z
        .number()
        .int()
        .min(0)
        .default(0)
        .describe('Exact millisecond cue point to drop into inside targetUri (default 0).'),
      fadeOutMs: z
        .number()
        .int()
        .min(0)
        .max(10000)
        .default(1800)
        .describe('Fade-out duration in ms (default 1800, max 10000).'),
      fadeInMs: z
        .number()
        .int()
        .min(0)
        .max(10000)
        .default(1500)
        .describe('Fade-in duration in ms (default 1500, max 10000).'),
      curve: z
        .enum(['scurve', 'linear', 'exp'])
        .default('scurve')
        .describe('Volume fade curve shape (default "scurve").'),
      eqSweep: z
        .enum(['none', 'bass_cut', 'low_pass', 'high_pass'])
        .default('none')
        .describe('Optional real-time 6-band EQ sweep during fade-out and release during fade-in.'),
      crossfadeMs: z
        .number()
        .int()
        .min(1000)
        .max(12000)
        .default(5000)
        .describe('Native crossfade duration when mode="crossfade" (1000..12000ms).'),
    },
    async (params) => {
      const timeoutMs = Math.max(20000, (params.fadeOutMs || 0) + (params.fadeInMs || 0) + 12000);
      return invoke('dj_live_switch', params, timeoutMs);
    }
  );

  server.tool(
    'dj_audio_console',
    'Inspect or control Spotify’s live audio console: global Crossfade (on/off, 0-12000ms), Automix, Gapless playback, and real-time 6-band Equalizer (60Hz, 150Hz, 400Hz, 1000Hz, 2400Hz, 15000Hz from -12 to +12 dB) with optional smooth timed EQ sweeps.',
    {
      action: z
        .enum(['get', 'set'])
        .default('get')
        .describe('"get" to inspect current audio & EQ settings, "set" to modify them.'),
      crossfade: z.boolean().optional().describe('Enable or disable global Spotify crossfade.'),
      crossfadeMs: z.number().int().min(0).max(12000).optional().describe('Global crossfade duration in ms (0..12000).'),
      automix: z.boolean().optional().describe('Enable or disable Spotify Automix.'),
      gapless: z.boolean().optional().describe('Enable or disable gapless playback.'),
      eqEnabled: z.boolean().optional().describe('Enable or disable the 6-band Equalizer.'),
      eqPreset: z
        .string()
        .optional()
        .describe('Equalizer preset key (e.g. "flat", "bassBooster", "bassReducer", "electronic", "hipHop", "vocalBooster").'),
      eqBands: z
        .object({
          hz60: z.number().min(-12).max(12).optional(),
          hz150: z.number().min(-12).max(12).optional(),
          hz400: z.number().min(-12).max(12).optional(),
          hz1000: z.number().min(-12).max(12).optional(),
          hz2400: z.number().min(-12).max(12).optional(),
          hz15000: z.number().min(-12).max(12).optional(),
        })
        .optional()
        .describe('Individual 6-band EQ gains in dB (-12 to +12).'),
      eqSweepMs: z
        .number()
        .int()
        .min(0)
        .max(10000)
        .default(0)
        .describe('Optional duration in ms to smoothly sweep EQ bands to their target values (default 0 = instant).'),
    },
    async (params) => {
      const timeoutMs = Math.max(15000, (params.eqSweepMs || 0) + 10000);
      return invoke('dj_audio_console', params, timeoutMs);
    }
  );

  server.tool(
    'batch_analyze_playlist_dj',
    'Rapidly scan an entire playlist (or "liked" for Liked Songs) to inspect every track’s BPM, musical key, Camelot code, mixability, and adjacent pair flow scores — enabling the AI DJ to plan harmonic setlists and pinpoint rough transitions.',
    {
      playlistUri: z.string().min(1).describe('Playlist URI (e.g. "spotify:playlist:...") or "liked".'),
      offset: z.number().int().min(0).default(0).describe('Starting track index (default 0).'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(50)
        .describe('Number of tracks to scan (default 50, max 100).'),
    },
    async ({ playlistUri, offset, limit }) => {
      try {
        const res = await bridge.call('dj_batch_playlist_features', { playlistUri, offset, limit }, 30000);
        return okResult(analyzePlaylistDjArc(res.playlist, res.tracks));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  return server;
}
