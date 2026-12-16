// Spicetify MCP Bridge Extension
// Connects Spotify Desktop internal APIs to the local Spicetify MCP Server over ws://127.0.0.1.
// Installed & configured automatically via `node cli.mjs install`.

(async function SpicetifyMCPBridge() {
  const DEFAULT_HOST = '127.0.0.1';
  const DEFAULT_PORT = Number('__SPICETIFY_MCP_PORT__') || 29487;
  const RAW_DEFAULT_TOKEN = '__SPICETIFY_MCP_TOKEN__';
  const DEFAULT_TOKEN = RAW_DEFAULT_TOKEN.startsWith('__SPICETIFY_') ? '' : RAW_DEFAULT_TOKEN;
  const STORAGE_PORT_KEY = 'spicetify-mcp:port';
  const STORAGE_TOKEN_KEY = 'spicetify-mcp:token';

  const MCP_ICON_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="3.25" cy="8" r="1.75" fill="currentColor" stroke="none"/>' +
    '<circle cx="12.75" cy="8" r="1.75" fill="currentColor" stroke="none"/>' +
    '<path d="M5 8h1.5l1-3.25 1.5 6.5 1-3.25H11"/>' +
    '<path d="M4.2 3.8A5.75 5.75 0 0 1 11.8 3.8"/>' +
    '<path d="M11.8 12.2A5.75 5.75 0 0 1 4.2 12.2"/>' +
    '</svg>';

  const REPEAT_MAP = { 0: 'off', 1: 'context', 2: 'track' };
  const REPEAT_REVERSE = { off: 0, context: 1, track: 2 };
  const BATCH_SIZE = 100;

  function safeStringify(value) {
    return JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitForSpicetify() {
    while (
      !window.Spicetify?.Player ||
      !window.Spicetify?.CosmosAsync ||
      !window.Spicetify?.Platform?.RootlistAPI ||
      !window.Spicetify?.Platform?.PlaylistAPI
    ) {
      await sleep(250);
    }
    return window.Spicetify;
  }

  const Spicetify = await waitForSpicetify();

  function isValidPort(value) {
    return Number.isInteger(value) && value >= 1024 && value <= 65535;
  }

  function getBridgeConfig() {
    let port = DEFAULT_PORT;
    let token = DEFAULT_TOKEN;
    try {
      const savedPort = Number(localStorage.getItem(STORAGE_PORT_KEY));
      if (isValidPort(savedPort)) port = savedPort;
      const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY);
      if (savedToken) token = savedToken;
    } catch {
      // ignore storage access issues
    }
    return { host: DEFAULT_HOST, port, token };
  }

  function setCustomPort(port) {
    if (!isValidPort(port)) {
      throw new Error('Port must be an integer between 1024 and 65535');
    }
    try {
      if (port === DEFAULT_PORT) {
        localStorage.removeItem(STORAGE_PORT_KEY);
      } else {
        localStorage.setItem(STORAGE_PORT_KEY, String(port));
      }
    } catch {
      // ignore storage errors
    }
  }

  let serverGraphqlHashes = {};

  // =========================================================
  // Formatting helpers
  // =========================================================

  function formatPlayerTrack(item) {
    if (!item) return null;
    const artists = Array.isArray(item.artists)
      ? item.artists.map((a) => ({ name: a.name, uri: a.uri }))
      : item.metadata?.artist_name
        ? [{ name: item.metadata.artist_name, uri: item.metadata.artist_uri || null }]
        : [];
    return {
      uri: item.uri || null,
      uid: item.uid || null,
      name: item.name || item.metadata?.title || null,
      type: item.type || item.mediaType || 'track',
      artists,
      album: item.album
        ? { name: item.album.name, uri: item.album.uri }
        : item.metadata?.album_title
          ? { name: item.metadata.album_title, uri: item.metadata.album_uri || null }
          : null,
      durationMs:
        item.duration?.milliseconds ??
        (item.metadata?.duration ? Number(item.metadata.duration) : null),
      isLocal: Boolean(item.isLocal),
      isExplicit: Boolean(item.isExplicit || item.metadata?.is_explicit === 'true'),
    };
  }

  function formatQueueEntry(entry) {
    if (!entry) return null;
    const track = entry.contextTrack || entry;
    const meta = track.metadata || {};
    const artists = [];
    if (meta.artist_name) {
      artists.push({ name: meta.artist_name, uri: meta.artist_uri || null });
    }
    for (let i = 1; i <= 5; i++) {
      if (meta[`artist_name:${i}`]) {
        artists.push({ name: meta[`artist_name:${i}`], uri: meta[`artist_uri:${i}`] || null });
      }
    }
    const provider = entry.provider || track.provider || 'context';
    return {
      uri: track.uri || null,
      uid: track.uid || null,
      name: meta.title || track.name || null,
      artists,
      album: meta.album_title ? { name: meta.album_title, uri: meta.album_uri || null } : null,
      durationMs: meta.duration ? Number(meta.duration) : null,
      provider,
      isManuallyQueued: provider === 'queue',
    };
  }

  function formatPlaylistTrack(item, index) {
    if (!item) return null;
    const artists = Array.isArray(item.artists)
      ? item.artists.map((a) => ({ name: a.name, uri: a.uri }))
      : [];
    return {
      index,
      uri: item.uri || null,
      uid: item.uid || item.rowId || null,
      name: item.name || null,
      artists,
      album: item.album ? { name: item.album.name, uri: item.album.uri } : null,
      durationMs: item.duration?.milliseconds ?? item.duration ?? null,
      addedAt: item.addedAt || null,
      isLocal: Boolean(item.isLocal),
      isPlayable: item.isPlayable !== false,
    };
  }

  function getActiveDevice() {
    try {
      const connectApi = Spicetify.Platform?.ConnectAPI;
      const active = connectApi?.getActiveDevice?.();
      if (active) {
        return {
          id: active.id || null,
          name: active.name || null,
          type: active.type || null,
          isActive: Boolean(active.isActive ?? true),
          isLocal: Boolean(active.isLocal ?? active.isSelf),
        };
      }
      const devices = connectApi?.getDevices?.() || Spicetify.Platform?.ConnectDevicesAPI?.getDevices?.() || [];
      const found = devices.find((d) => d.isActive);
      if (found) {
        return {
          id: found.id || null,
          name: found.name || null,
          type: found.type || null,
          isActive: true,
          isLocal: Boolean(found.isLocal ?? found.isSelf),
        };
      }
    } catch {
      // Ignore if ConnectAPI shape differs across versions
    }
    return null;
  }

  function buildPlaylistTree(items, depth = 0, maxDepth = 10) {
    if (!Array.isArray(items) || depth > maxDepth) return [];
    const result = [];
    for (const item of items) {
      if (!item) continue;
      if (item.type === 'folder') {
        result.push({
          type: 'folder',
          name: item.name || 'Untitled Folder',
          uri: item.uri || null,
          children: buildPlaylistTree(item.items || [], depth + 1, maxDepth),
        });
      } else if (item.type === 'playlist') {
        result.push({
          type: 'playlist',
          name: item.name || 'Untitled Playlist',
          uri: item.uri || null,
          trackCount: item.totalLength ?? item.length ?? null,
          owner: item.owner?.displayName || item.owner?.name || item.owner?.username || null,
          isOwnedBySelf: Boolean(item.isOwnedBySelf),
          isCollaborative: Boolean(item.isCollaborative),
        });
      }
    }
    return result;
  }

  function extractSearchItems(section, kind) {
    const rawItems = section?.items || [];
    const results = [];
    for (const entry of rawItems) {
      const data = entry?.item?.data || entry?.data || entry;
      if (!data) continue;
      if (kind === 'track') {
        if (data.__typename && data.__typename !== 'Track' && !data.uri?.startsWith('spotify:track:')) continue;
        results.push({
          type: 'track',
          uri: data.uri || null,
          name: data.name || null,
          artists: (data.artists?.items || []).map((a) => ({
            name: a.profile?.name || a.name || null,
            uri: a.uri || null,
          })),
          album: data.albumOfTrack
            ? { name: data.albumOfTrack.name || null, uri: data.albumOfTrack.uri || null }
            : null,
          durationMs: data.duration?.totalMilliseconds ?? null,
        });
      } else if (kind === 'artist') {
        if (data.__typename && data.__typename !== 'Artist' && !data.uri?.startsWith('spotify:artist:')) continue;
        results.push({
          type: 'artist',
          uri: data.uri || null,
          name: data.profile?.name || data.name || null,
        });
      } else if (kind === 'album') {
        if (data.__typename && data.__typename !== 'Album' && !data.uri?.startsWith('spotify:album:')) continue;
        results.push({
          type: 'album',
          uri: data.uri || null,
          name: data.name || null,
          artists: (data.artists?.items || []).map((a) => ({
            name: a.profile?.name || a.name || null,
            uri: a.uri || null,
          })),
          releaseYear: data.date?.year ?? null,
        });
      } else if (kind === 'playlist') {
        if (data.__typename && data.__typename !== 'Playlist' && !data.uri?.startsWith('spotify:playlist:')) continue;
        results.push({
          type: 'playlist',
          uri: data.uri || null,
          name: data.name || null,
          description: data.description || null,
          owner: data.ownerV2?.data?.name || data.ownerV2?.data?.username || null,
        });
      }
    }
    return {
      totalCount: section?.totalCount ?? results.length,
      items: results,
    };
  }

  function resolveGraphQLDef(name) {
    return Spicetify.GraphQL?.Definitions?.[name] || serverGraphqlHashes[name] || null;
  }

  function resolvePlatformService(name) {
    if (Spicetify.Platform?.[name]) return Spicetify.Platform[name];
    try {
      const r = Spicetify.Platform?.Registry?.resolve?.(Symbol.for(name));
      if (r) return r;
    } catch {
      // ignore
    }
    try {
      const m = Spicetify.Platform?.Registry?._map;
      if (m) {
        for (const [sym, val] of m.entries()) {
          if (String(sym).includes(name)) return val?.instance || val;
        }
      }
    } catch {
      // ignore
    }
    return null;
  }

  async function runGraphQLQuery(name, variables = {}) {
    const def = resolveGraphQLDef(name);
    if (!def || !Spicetify.GraphQL?.Request) {
      throw new Error(`GraphQL query "${name}" definition is unavailable on this Spotify client.`);
    }
    const res = await Spicetify.GraphQL.Request(def, variables);
    if (res?.errors?.length) {
      throw new Error(`GraphQL ${name}: ${res.errors.map((e) => e.message).join('; ')}`);
    }
    return res?.data || {};
  }

  function bytesToBase64(rawBytes) {
    if (!rawBytes) return null;
    let u8 = null;
    if (rawBytes instanceof Uint8Array) {
      u8 = rawBytes;
    } else if (Array.isArray(rawBytes)) {
      u8 = Uint8Array.from(rawBytes);
    } else if (typeof rawBytes === 'object') {
      if (rawBytes.value) return bytesToBase64(rawBytes.value);
      const keys = Object.keys(rawBytes);
      if (keys.length > 0 && /^\d+$/.test(keys[0])) {
        u8 = new Uint8Array(keys.length);
        for (const k of keys) {
          const idx = Number(k);
          if (idx >= 0 && idx < u8.length) u8[idx] = Number(rawBytes[k]) & 0xff;
        }
      }
    }
    if (!u8 || u8.length === 0) return null;
    let bin = '';
    const CHUNK = 8192;
    for (let i = 0; i < u8.length; i += CHUNK) {
      bin += String.fromCharCode(...u8.subarray(i, i + CHUNK));
    }
    return btoa(bin);
  }

  async function searchViaCosmosFallback(query, type, limit, offset) {
    const typeParam = type === 'all' ? 'track,artist,album,playlist' : type;
    const url =
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}` +
      `&type=${encodeURIComponent(typeParam)}&limit=${limit}&offset=${offset}`;
    const res = await Spicetify.CosmosAsync.get(url);
    const out = { source: 'cosmos-fallback', query, type };
    if (res?.tracks) {
      out.tracks = {
        totalCount: res.tracks.total,
        items: (res.tracks.items || []).map((t) => ({
          type: 'track',
          uri: t.uri,
          name: t.name,
          artists: (t.artists || []).map((a) => ({ name: a.name, uri: a.uri })),
          album: t.album ? { name: t.album.name, uri: t.album.uri } : null,
          durationMs: t.duration_ms,
        })),
      };
    }
    if (res?.artists) {
      out.artists = {
        totalCount: res.artists.total,
        items: (res.artists.items || []).map((a) => ({
          type: 'artist',
          uri: a.uri,
          name: a.name,
        })),
      };
    }
    if (res?.albums) {
      out.albums = {
        totalCount: res.albums.total,
        items: (res.albums.items || []).map((al) => ({
          type: 'album',
          uri: al.uri,
          name: al.name,
          artists: (al.artists || []).map((a) => ({ name: a.name, uri: a.uri })),
          releaseYear: al.release_date ? Number(al.release_date.slice(0, 4)) : null,
        })),
      };
    }
    if (res?.playlists) {
      out.playlists = {
        totalCount: res.playlists.total,
        items: (res.playlists.items || [])
          .filter(Boolean)
          .map((p) => ({
            type: 'playlist',
            uri: p.uri,
            name: p.name,
            description: p.description || null,
            owner: p.owner?.display_name || p.owner?.id || null,
          })),
      };
    }
    return out;
  }

  // =========================================================
  // RPC Handlers (12 tools)
  // =========================================================

  const handlers = {
    async get_now_playing() {
      const data = Spicetify.Player.data;
      const durationMs = Spicetify.Player.getDuration?.() ?? data?.duration ?? 0;
      const progressMs = Spicetify.Player.getProgress?.() ?? data?.positionAsOfTimestamp ?? 0;
      const repeatNum = Spicetify.Player.getRepeat?.() ?? data?.repeat ?? 0;

      return {
        isPlaying: Boolean(Spicetify.Player.isPlaying?.() ?? (data ? !data.isPaused : false)),
        isPaused: Boolean(data?.isPaused ?? true),
        track: formatPlayerTrack(data?.item),
        progressMs,
        durationMs,
        progressFormatted: Spicetify.Player.formatTime ? Spicetify.Player.formatTime(progressMs) : null,
        durationFormatted: Spicetify.Player.formatTime ? Spicetify.Player.formatTime(durationMs) : null,
        contextUri: data?.context?.uri || null,
        volume: Spicetify.Player.getVolume?.() ?? null,
        isMuted: Boolean(Spicetify.Player.getMute?.() ?? false),
        shuffle: Boolean(Spicetify.Player.getShuffle?.() ?? data?.shuffle ?? false),
        smartShuffle: Boolean(data?.smartShuffle ?? false),
        repeat: REPEAT_MAP[repeatNum] || 'off',
        isLiked: Boolean(Spicetify.Player.getHeart?.() ?? false),
        activeDevice: getActiveDevice(),
        currentRoute: Spicetify.Platform?.History?.location?.pathname || null,
      };
    },

    async get_queue({ limit = 30, includePrevious = false } = {}) {
      const q = Spicetify.Queue;
      if (!q) {
        return { current: null, nextTracks: [], totalNext: 0 };
      }
      const nextAll = Array.isArray(q.nextTracks) ? q.nextTracks : [];
      const nextTracks = nextAll.slice(0, limit).map(formatQueueEntry).filter(Boolean);
      const manuallyQueuedCount = nextAll.filter((t) => (t?.provider || t?.contextTrack?.provider) === 'queue').length;

      const out = {
        queueRevision: q.queueRevision || null,
        current: formatQueueEntry(q.track),
        manuallyQueuedCount,
        totalNext: nextAll.length,
        nextTracks,
      };

      if (includePrevious) {
        const prevAll = Array.isArray(q.prevTracks) ? q.prevTracks : [];
        out.prevTracks = prevAll.slice(-limit).map(formatQueueEntry).filter(Boolean);
      }
      return out;
    },

    async list_playlists_tree({ includeLikedCount = true, maxDepth = 10 } = {}) {
      const rootlist = await Spicetify.Platform.RootlistAPI.getContents();
      const tree = buildPlaylistTree(rootlist?.items || [], 0, maxDepth);

      let likedSongsCount = null;
      if (includeLikedCount && Spicetify.Platform.LibraryAPI?.getTracks) {
        try {
          const liked = await Spicetify.Platform.LibraryAPI.getTracks({ offset: 0, limit: 1 });
          likedSongsCount = liked?.unfilteredTotalLength ?? liked?.totalLength ?? null;
        } catch {
          likedSongsCount = null;
        }
      }

      return {
        totalTopLevel: tree.length,
        likedSongsCount,
        tree,
      };
    },

    async get_playlist_tracks({ playlistUri, offset = 0, limit = 50 } = {}) {
      if (!playlistUri) throw new Error('playlistUri is required');

      if (playlistUri === 'liked' || playlistUri === 'spotify:collection:tracks') {
        const res = await Spicetify.Platform.LibraryAPI.getTracks({ offset, limit });
        const items = (res?.items || []).map((t, i) => formatPlaylistTrack(t, offset + i));
        return {
          playlist: {
            uri: 'liked',
            name: 'Liked Songs',
          },
          total: res?.unfilteredTotalLength ?? res?.totalLength ?? items.length,
          offset,
          limit,
          items,
        };
      }

      let playlistMeta = null;
      let contents = null;
      if (typeof Spicetify.Platform.PlaylistAPI.getPlaylist === 'function') {
        const pl = await Spicetify.Platform.PlaylistAPI.getPlaylist(playlistUri, {}, { offset, limit });
        playlistMeta = pl?.metadata
          ? {
              uri: pl.metadata.uri || playlistUri,
              name: pl.metadata.name || null,
              description: pl.metadata.description || null,
              owner: pl.metadata.owner?.displayName || pl.metadata.owner?.name || null,
              totalLength: pl.metadata.totalLength ?? pl.contents?.totalLength ?? null,
            }
          : { uri: playlistUri };
        contents = pl?.contents;
      }

      if (!contents) {
        contents = await Spicetify.Platform.PlaylistAPI.getContents(playlistUri, { offset, limit });
      }

      const rawItems = contents?.items || [];
      const items = rawItems.map((t, i) => formatPlaylistTrack(t, offset + i));
      return {
        playlist: playlistMeta || { uri: playlistUri },
        total: contents?.totalLength ?? items.length,
        offset,
        limit,
        items,
      };
    },

    async search({ query, type = 'track', limit = 10, offset = 0 } = {}) {
      if (!query) throw new Error('query is required');

      const queryNameByType = {
        track: 'searchTracks',
        artist: 'searchArtists',
        album: 'searchAlbums',
        playlist: 'searchPlaylists',
        all: 'searchDesktop',
      };
      const queryName = queryNameByType[type] || 'searchTracks';
      const def = resolveGraphQLDef(queryName);

      if (def && Spicetify.GraphQL?.Request) {
        try {
          const variables = {
            searchTerm: query,
            offset,
            limit,
            numberOfTopResults: Math.min(limit, 20),
            includeAudiobooks: false,
            includeArtistHasConcertsField: false,
            includePreReleases: false,
            includeLocalConcertsField: false,
            includeAuthors: false,
            includeAlbumPreReleases: false,
            includeEpisodeContentRatingsV2: false,
          };

          const res = await Spicetify.GraphQL.Request(def, variables);
          if (res?.errors?.length) {
            throw new Error(res.errors.map((e) => e.message).join('; '));
          }
          const searchV2 = res?.data?.searchV2;
          if (!searchV2) {
            throw new Error(`GraphQL ${queryName} returned empty searchV2`);
          }

          if (type === 'track') {
            return { source: 'graphql', query, type, tracks: extractSearchItems(searchV2.tracksV2, 'track') };
          }
          if (type === 'artist') {
            return { source: 'graphql', query, type, artists: extractSearchItems(searchV2.artists, 'artist') };
          }
          if (type === 'album') {
            return { source: 'graphql', query, type, albums: extractSearchItems(searchV2.albumsV2, 'album') };
          }
          if (type === 'playlist') {
            return { source: 'graphql', query, type, playlists: extractSearchItems(searchV2.playlists, 'playlist') };
          }
          return {
            source: 'graphql',
            query,
            type: 'all',
            tracks: extractSearchItems(searchV2.tracksV2, 'track'),
            artists: extractSearchItems(searchV2.artists, 'artist'),
            albums: extractSearchItems(searchV2.albumsV2, 'album'),
            playlists: extractSearchItems(searchV2.playlists, 'playlist'),
          };
        } catch (err) {
          console.warn('[spicetify-mcp] GraphQL search failed, falling back to CosmosAsync:', err);
        }
      }

      return searchViaCosmosFallback(query, type, limit, offset);
    },

    async playback_control(params = {}) {
      const { action } = params;
      switch (action) {
        case 'play':
          Spicetify.Player.play();
          break;
        case 'pause':
          Spicetify.Player.pause();
          break;
        case 'toggle_play':
          Spicetify.Player.togglePlay();
          break;
        case 'next':
          Spicetify.Player.next();
          break;
        case 'previous':
          Spicetify.Player.back();
          break;
        case 'seek':
          if (typeof params.positionMs !== 'number') throw new Error('positionMs is required for action="seek"');
          Spicetify.Player.seek(params.positionMs);
          break;
        case 'set_volume':
          if (typeof params.volume !== 'number') throw new Error('volume (0..1) is required for action="set_volume"');
          Spicetify.Player.setVolume(Math.max(0, Math.min(1, params.volume)));
          break;
        case 'set_mute':
          if (typeof params.mute !== 'boolean') throw new Error('mute (boolean) is required for action="set_mute"');
          Spicetify.Player.setMute(params.mute);
          break;
        case 'set_shuffle':
          if (typeof params.shuffle !== 'boolean') throw new Error('shuffle (boolean) is required for action="set_shuffle"');
          Spicetify.Player.setShuffle(params.shuffle);
          break;
        case 'set_repeat': {
          const mode = REPEAT_REVERSE[params.repeat];
          if (mode === undefined) throw new Error('repeat ("off" | "context" | "track") is required for action="set_repeat"');
          Spicetify.Player.setRepeat(mode);
          break;
        }
        case 'toggle_like':
          Spicetify.Player.toggleHeart();
          break;
        case 'set_sleep_timer': {
          const timerMap = { off: 0, 5: 1, 10: 2, 15: 3, 30: 4, 45: 5, 60: 6, end_of_track: 7 };
          const rawVal = params.sleepTimer ?? 'off';
          const timerCode = timerMap[String(rawVal)] ?? timerMap[rawVal];
          if (timerCode === undefined) {
            throw new Error('sleepTimer must be "off", "end_of_track", or one of 5, 10, 15, 30, 45, 60 (minutes)');
          }
          if (!Spicetify.Platform?.PlayerAPI?.setSleepTimer) {
            throw new Error('PlayerAPI.setSleepTimer is not available on this Spotify client.');
          }
          await Spicetify.Platform.PlayerAPI.setSleepTimer(timerCode);
          break;
        }
        case 'set_speed': {
          if (typeof params.speed !== 'number' || !Number.isFinite(params.speed)) {
            throw new Error('speed (0.5..3.5) is required for action="set_speed"');
          }
          const clamped = Math.max(0.5, Math.min(3.5, Math.round(params.speed * 20) / 20));
          if (!Spicetify.Platform?.PlayerAPI?.setSpeed) {
            throw new Error('PlayerAPI.setSpeed is not available on this Spotify client.');
          }
          await Spicetify.Platform.PlayerAPI.setSpeed(clamped);
          break;
        }
        default:
          throw new Error(`Unsupported playback action: ${action}`);
      }

      await sleep(120);
      return {
        ok: true,
        action,
        nowPlaying: await handlers.get_now_playing(),
      };
    },

    async play_uri({ uri, contextUri } = {}) {
      if (!uri) throw new Error('uri is required');
      if (contextUri && Spicetify.Platform?.PlayerAPI?.play) {
        await Spicetify.Platform.PlayerAPI.play({ uri: contextUri }, {}, { skipTo: { uri } });
      } else {
        await Spicetify.Player.playUri(uri, contextUri ? { uri: contextUri } : {}, {});
      }
      await sleep(150);
      return {
        ok: true,
        uri,
        contextUri: contextUri || null,
        nowPlaying: await handlers.get_now_playing(),
      };
    },

    async add_to_queue({ uris } = {}) {
      if (!Array.isArray(uris) || uris.length === 0) {
        throw new Error('uris must be a non-empty array');
      }
      await Spicetify.addToQueue(uris.map((uri) => ({ uri })));
      return {
        ok: true,
        addedCount: uris.length,
        uris,
      };
    },

    async navigate_to({ target } = {}) {
      if (!target) throw new Error('target is required');
      let pathname = target;
      if (!target.startsWith('/')) {
        if (target.startsWith('spotify:search:')) {
          const q = target.slice('spotify:search:'.length);
          pathname = `/search/${encodeURIComponent(q)}`;
        } else {
          const parsed = Spicetify.URI.from(target);
          if (!parsed) {
            throw new Error(`Invalid Spotify URI or route path: ${target}`);
          }
          pathname = parsed.toURLPath(true);
        }
      }
      Spicetify.Platform.History.push(pathname);
      return {
        ok: true,
        target,
        navigatedTo: pathname,
      };
    },

    async create_playlist({ name, folderUri, trackUris } = {}) {
      if (!name) throw new Error('name is required');
      const location = folderUri ? { after: { uri: folderUri } } : { before: 'start' };
      const playlistUri = await Spicetify.Platform.RootlistAPI.createPlaylist(name, location);
      if (!playlistUri) {
        throw new Error('RootlistAPI.createPlaylist returned null');
      }

      let addedCount = 0;
      if (Array.isArray(trackUris) && trackUris.length > 0) {
        // Brief pause for local core-playlist hydration before adding initial tracks
        await sleep(200);
        for (let i = 0; i < trackUris.length; i += BATCH_SIZE) {
          const batch = trackUris.slice(i, i + BATCH_SIZE);
          await Spicetify.Platform.PlaylistAPI.add(playlistUri, batch, { after: 'end' });
          addedCount += batch.length;
        }
      }

      return {
        ok: true,
        name,
        playlistUri,
        folderUri: folderUri || null,
        addedCount,
      };
    },

    async add_tracks_to_playlist({ playlistUri, trackUris, position = 'end' } = {}) {
      if (!playlistUri) throw new Error('playlistUri is required');
      if (!Array.isArray(trackUris) || trackUris.length === 0) {
        throw new Error('trackUris must be a non-empty array');
      }

      const posOpt = position === 'start' ? { before: 'start' } : { after: 'end' };
      // If inserting at start with multiple chunks, iterate chunks in reverse so final order matches input
      if (position === 'start') {
        const chunks = [];
        for (let i = 0; i < trackUris.length; i += BATCH_SIZE) {
          chunks.push(trackUris.slice(i, i + BATCH_SIZE));
        }
        for (let i = chunks.length - 1; i >= 0; i--) {
          await Spicetify.Platform.PlaylistAPI.add(playlistUri, chunks[i], posOpt);
        }
      } else {
        for (let i = 0; i < trackUris.length; i += BATCH_SIZE) {
          const batch = trackUris.slice(i, i + BATCH_SIZE);
          await Spicetify.Platform.PlaylistAPI.add(playlistUri, batch, posOpt);
        }
      }

      let totalLength = null;
      try {
        const meta = await Spicetify.Platform.PlaylistAPI.getMetadata(playlistUri);
        totalLength = meta?.totalLength ?? null;
      } catch {
        // optional
      }

      return {
        ok: true,
        playlistUri,
        addedCount: trackUris.length,
        position,
        totalLength,
      };
    },

    async remove_tracks_from_playlist({
      playlistUri,
      items,
      trackUris,
      removeAllDuplicates = false,
      dryRun = false,
    } = {}) {
      if (!playlistUri) throw new Error('playlistUri is required');

      let targets = [];
      if (Array.isArray(items) && items.length > 0) {
        targets = items.map((it) => ({ uri: it.uri, uid: it.uid, name: it.name || null }));
      } else if (Array.isArray(trackUris) && trackUris.length > 0) {
        const remainingCounts = new Map();
        for (const u of trackUris) {
          remainingCounts.set(u, (remainingCounts.get(u) || 0) + 1);
        }
        const wantedSet = new Set(trackUris);
        let offset = 0;
        const pageSize = 200;

        while (true) {
          const page = await Spicetify.Platform.PlaylistAPI.getContents(playlistUri, {
            offset,
            limit: pageSize,
          });
          const pageItems = page?.items || [];
          for (const track of pageItems) {
            if (!track?.uri || !wantedSet.has(track.uri)) continue;
            if (!removeAllDuplicates) {
              const left = remainingCounts.get(track.uri) || 0;
              if (left <= 0) continue;
              remainingCounts.set(track.uri, left - 1);
            }
            const uid = track.uid || track.rowId;
            if (uid) {
              targets.push({ uri: track.uri, uid, name: track.name || null });
            }
          }

          offset += pageItems.length;
          const total = page?.totalLength ?? 0;
          if (pageItems.length === 0 || offset >= total) break;
          if (!removeAllDuplicates && [...remainingCounts.values()].every((c) => c <= 0)) break;
        }
      } else {
        throw new Error('Must provide either "items" ([{ uri, uid }]) or "trackUris"');
      }

      if (dryRun) {
        return {
          ok: true,
          dryRun: true,
          playlistUri,
          matchedCount: targets.length,
          matched: targets,
        };
      }

      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        const batch = targets.slice(i, i + BATCH_SIZE).map(({ uri, uid }) => ({ uri, uid }));
        await Spicetify.Platform.PlaylistAPI.remove(playlistUri, batch);
      }

      return {
        ok: true,
        dryRun: false,
        playlistUri,
        removedCount: targets.length,
        removed: targets,
      };
    },

    // =========================================================
    // 4. AI DJ Engine Handlers (v2)
    // =========================================================

    async dj_fetch_track_raw({
      uri,
      includeAudioAnalysis = true,
      includeLyrics = true,
      includeWaveform = true,
    } = {}) {
      const nowState = Spicetify.Platform?.PlayerAPI?.getState?.() || {};
      const nowItem = nowState.item || Spicetify.Player?.data?.item || null;
      const targetUri = uri || nowItem?.uri;
      if (!targetUri || !targetUri.startsWith('spotify:track:')) {
        throw new Error('A valid spotify:track:... URI is required (or start playing a track first).');
      }
      const trackId = targetUri.split(':')[2];
      const mixApi = getPlaylistMixingApi();
      const metaExt = getMetadataExtensionsApi(mixApi);

      // Build basic track info from nowPlaying if matching, else best-effort fetch
      let trackInfo = null;
      if (nowItem?.uri === targetUri) {
        trackInfo = formatPlayerTrack(nowItem);
      }

      const extIds = [217, 219, 222, 247, 257]; // BEATS, MIXABILITY, AUDIO_ATTRIBUTES_V2, COMMON_TRANSITION_POINT, SPEEDABILITY
      if (includeWaveform) extIds.push(237, 218); // THREEBAND_WAVEFORMS, VOCAL_ACTIVITY

      const [extData, audioData, lyrics, metaFallback] = await Promise.all([
        fetchTrackMetadataExtensions(metaExt, targetUri, extIds),
        includeAudioAnalysis
          ? Spicetify.getAudioData(targetUri)
              .then((d) =>
                d
                  ? {
                      track: d.track || null,
                      bars: (d.bars || []).map((b) => ({ start: b.start, duration: b.duration })),
                      beats: (d.beats || []).map((b) => ({ start: b.start, duration: b.duration })),
                      sections: d.sections || [],
                      segments: (d.segments || []).map((s) => ({
                        start: s.start,
                        duration: s.duration,
                        loudness_max: s.loudness_max,
                        pitches: s.pitches,
                        timbre: s.timbre,
                      })),
                    }
                  : null
              )
              .catch(() => null)
          : Promise.resolve(null),
        includeLyrics && Spicetify.CosmosAsync?.get
          ? Spicetify.CosmosAsync.get(
              `https://spclient.wg.spotify.com/color-lyrics/v2/track/${trackId}?format=json&vocalRemoval=false&market=from_token`
            ).catch(() => null)
          : Promise.resolve(null),
        !trackInfo
          ? fetchTrackMetaFallback(targetUri, trackId)
          : Promise.resolve(null),
      ]);

      const speedRaw = extData[257]?.value;
      const speedable = speedRaw
        ? (speedRaw[0] === 8 && speedRaw[1] === 1) || Boolean(extData[257]?.speedable)
        : null;

      return {
        uri: targetUri,
        track: trackInfo || metaFallback || { uri: targetUri, name: null, artists: [], durationMs: null },
        beats: extData[217] || null,
        mixable: extData[219]?.mixable ?? null,
        speedable,
        audioAttributes: extData[222] || null,
        vocalActivity: extData[218] ? bytesToBase64(extData[218]) : null,
        commonTransitionPoints: extData[247] ? bytesToBase64(extData[247]) : null,
        waveform: extData[237]
          ? {
              sampleRate: extData[237].sampleRate || 44100,
              sampleWindowSizeMs: extData[237].sampleWindowSizeMs || 20,
              lows: Array.from(extData[237].lows || []),
              mids: Array.from(extData[237].mids || []),
              highs: Array.from(extData[237].highs || []),
            }
          : null,
        audioData,
        lyrics,
      };
    },

    async dj_get_native_transition_candidates({ trackAUri, trackBUri } = {}) {
      if (!trackAUri || !trackBUri) {
        throw new Error('trackAUri and trackBUri are required');
      }
      const mixApi = requirePlaylistMixingApi();
      try {
        return await mixApi.getAutoTransitionCandidatesForTrackPair(trackAUri, trackBUri);
      } catch {
        const autoTransition = await mixApi.getAutoTransitionForTrackPair(trackAUri, trackBUri);
        return { autoTransition, beatmatchedCandidate: null, beatmatchOverrideAllowed: false };
      }
    },

    async dj_get_style_curves({ presetId, volumeStyleId, eqStyleId, filterFxStyleId, loopingStyleId } = {}) {
      const mixApi = requirePlaylistMixingApi();
      let volId = volumeStyleId;
      let eqId = eqStyleId;
      let fltId = filterFxStyleId;
      let loopId = loopingStyleId;
      let presetMeta = null;

      if (Number.isInteger(presetId) && presetId > 0) {
        try {
          const pRes = await mixApi.getStylesForPresetIds([presetId]);
          presetMeta = pRes?.presetStyles?.[0] || null;
          if (presetMeta) {
            if (!Number.isInteger(volId)) volId = presetMeta.volumeStyle?.id ?? presetMeta.volumeStyleId;
            if (!Number.isInteger(eqId)) eqId = presetMeta.eqStyle?.id ?? presetMeta.eqStyleId;
            if (!Number.isInteger(fltId)) fltId = presetMeta.filterFxStyle?.id ?? presetMeta.filterFxStyleId;
            if (!Number.isInteger(loopId)) loopId = presetMeta.loopingStyle?.id ?? presetMeta.loopingStyleId;
          }
        } catch {
          // optional
        }
      }

      const [volRes, eqRes, fltRes, loopRes] = await Promise.all([
        Number.isInteger(volId) && volId > 0
          ? mixApi.getVolumeStylesForVolumeStyleIds([volId], 100).catch(() => null)
          : Promise.resolve(null),
        Number.isInteger(eqId) && eqId > 0
          ? mixApi.getEqStylesForEqStyleIds([eqId], 100).catch(() => null)
          : Promise.resolve(null),
        Number.isInteger(fltId) && fltId > 0
          ? mixApi.getFilterFxStylesForFilterFxStyleIds([fltId], 100).catch(() => null)
          : Promise.resolve(null),
        Number.isInteger(loopId) && loopId > 0
          ? mixApi.getLoopingBlocksForLoopingStyleIds([loopId]).catch(() => null)
          : Promise.resolve(null),
      ]);

      return {
        presetMeta,
        volumeStyle: volRes?.volumeStyles?.[0] || null,
        volumeValueSemantics: volRes?.valueSemantics || null,
        eqStyle: eqRes?.eqStyles?.[0] || null,
        eqValueSemantics: eqRes?.valueSemantics || null,
        filterFxStyle: fltRes?.filterFxStyles?.[0] || null,
        filterFxValueSemantics: fltRes?.valueSemantics || null,
        loopingBlocks: loopRes?.loopingStyleBlocks?.[0] || null,
      };
    },

    async dj_preview_transition(params = {}) {
      const { action = 'play' } = params;
      const mixApi = requirePlaylistMixingApi();

      if (action === 'stop') {
        await mixApi.cleanupTransitionPreview();
        return {
          ok: true,
          action: 'stop',
          active: Boolean(mixApi.isTransitionPreviewActive?.()),
          state: mixApi.getTransitionPreviewState?.() || null,
        };
      }

      if (action === 'status') {
        return {
          ok: true,
          action: 'status',
          active: Boolean(mixApi.isTransitionPreviewActive?.()),
          state: mixApi.getTransitionPreviewState?.() || null,
          progress: mixApi.getTransitionPreviewProgress?.() || null,
        };
      }

      const { trackAUri, trackBUri, contextUri } = params;
      if (!trackAUri || !trackBUri) {
        throw new Error('trackAUri and trackBUri are required for action="play"');
      }

      const recipe = await buildNativeTransitionRecipe(mixApi, params);
      const warnings = collectTransitionWarnings(recipe);
      await mixApi.playTransitionPreview(recipe, contextUri || trackAUri, trackAUri, trackBUri);
      await sleep(180);

      return {
        ok: true,
        action: 'play',
        recipe,
        ...(warnings.length ? { warnings } : {}),
        previewState: mixApi.getTransitionPreviewState?.() || null,
      };
    },

    async dj_set_playlist_mix(params = {}) {
      const { playlistUri, action } = params;
      if (!playlistUri) throw new Error('playlistUri is required');
      const mixApi = requirePlaylistMixingApi();

      if (action === 'enable') {
        await mixApi.setMixState(playlistUri, true);
        return { ok: true, playlistUri, mixEnabled: true };
      }
      if (action === 'disable') {
        await mixApi.setMixState(playlistUri, false);
        return { ok: true, playlistUri, mixEnabled: false };
      }

      // Resolve adjacent pair (trackA -> trackB) & uid inside playlist
      const pair = await resolvePlaylistTransitionPair(playlistUri, params);

      if (action === 'get_transition') {
        const composed = await mixApi.getComposedTransitionForTrackPair(
          playlistUri,
          pair.trackAUri,
          pair.trackBUri,
          { trackAUid: pair.trackAUid }
        );
        return { ok: true, playlistUri, pair, transition: composed };
      }

      if (action === 'play_transition') {
        await mixApi.playTransition(pair.trackAUri, pair.trackBUri, playlistUri, {
          trackAUid: pair.trackAUid,
          trackBUid: pair.trackBUid,
        });
        await sleep(180);
        return {
          ok: true,
          action: 'play_transition',
          playlistUri,
          pair,
          nowPlaying: await handlers.get_now_playing(),
        };
      }

      if (action === 'set_transition') {
        if (params.mode === 'reset_auto') {
          await mixApi.setTransitionForTrack(playlistUri, pair.trackAUid, undefined);
          return { ok: true, action: 'reset_auto', playlistUri, pair };
        }

        const recipe = await buildNativeTransitionRecipe(mixApi, {
          ...params,
          trackAUri: pair.trackAUri,
          trackBUri: pair.trackBUri,
          trackARowId: pair.trackAUid,
          trackBRowId: pair.trackBUid,
        });
        const warnings = collectTransitionWarnings(recipe);
        await mixApi.setTransitionForTrack(playlistUri, pair.trackAUid, recipe);
        return {
          ok: true,
          action: 'set_transition',
          playlistUri,
          pair,
          recipe,
          ...(warnings.length ? { warnings } : {}),
        };
      }

      throw new Error(`Unsupported dj_set_playlist_mix action: ${action}`);
    },

    async dj_live_switch({
      targetUri,
      contextUri,
      mode = 'smooth_fade',
      startAtMs = 0,
      fadeOutMs = 1800,
      fadeInMs = 1500,
      curve = 'scurve',
      eqSweep = 'none',
      crossfadeMs = 5000,
    } = {}) {
      if (!targetUri) throw new Error('targetUri is required');
      const gen = ++liveSwitchGeneration;

      if (mode === 'crossfade') {
        const playback = Spicetify.Platform?.SettingsAPI?.playback;
        if (playback?.audioCrossfade && playback?.audioCrossfadeMs) {
          const clampedMs = Math.max(1000, Math.min(12000, Math.round(crossfadeMs)));
          await playback.audioCrossfade.setValue(true);
          await playback.audioCrossfadeMs.setValue(clampedMs);
        }
        await Spicetify.addToQueue([{ uri: targetUri }]);
        await sleep(120);
        Spicetify.Player.next();
        await sleep(300);
        if (startAtMs > 0) {
          Spicetify.Player.seek(startAtMs);
        }
        return {
          ok: true,
          mode: 'crossfade',
          targetUri,
          crossfadeMs,
          startAtMs,
          nowPlaying: await handlers.get_now_playing(),
        };
      }

      // Default: smooth_fade (high-FPS volume curve + optional real-time EQ sweep + exact cue jump)
      const startVol = Number(Spicetify.Player.getVolume?.() ?? Spicetify.Platform?.PlaybackAPI?._volume ?? 0.8);
      const safeVol = Number.isFinite(startVol) && startVol > 0.05 ? startVol : 0.8;
      const eqApi = eqSweep !== 'none' ? Spicetify.Platform?.EqualizerAPI : null;
      const prevEq = eqApi ? await captureEqSnapshot(eqApi) : null;

      try {
        if (eqApi && prevEq && !prevEq.enabled) {
          eqApi.setEnabledState?.(true);
        }

        // Phase 1: Fade out current track (+ optional EQ sweep)
        if (fadeOutMs > 0 && Spicetify.Player.isPlaying?.()) {
          await runAudioRamp({
            durationMs: Math.min(10000, fadeOutMs),
            curve,
            isCancelled: () => gen !== liveSwitchGeneration,
            onStep: (t) => {
              Spicetify.Player.setVolume(Math.max(0.01, safeVol * (1 - t)));
              if (eqApi && prevEq) applyEqSweepStep(eqApi, prevEq, eqSweep, t);
            },
          });
        }

        if (gen !== liveSwitchGeneration) {
          return { ok: false, cancelled: true, targetUri };
        }

        // Phase 2: Switch track & cue to startAtMs
        if (contextUri && Spicetify.Platform?.PlayerAPI?.play) {
          await Spicetify.Platform.PlayerAPI.play(
            { uri: contextUri },
            {},
            { skipTo: { uri: targetUri }, ...(startAtMs > 0 ? { seekTo: startAtMs } : {}) }
          );
        } else {
          await Spicetify.Player.playUri(targetUri, {}, {});
          // Wait briefly for track load before seeking to exact cue point
          for (let i = 0; i < 15; i++) {
            const curUri = Spicetify.Platform?.PlayerAPI?.getState?.()?.item?.uri;
            if (curUri === targetUri) break;
            await sleep(80);
          }
          if (startAtMs > 0) {
            Spicetify.Player.seek(startAtMs);
          }
        }

        // Phase 3: Smooth fade in + restore EQ
        if (fadeInMs > 0) {
          await runAudioRamp({
            durationMs: Math.min(10000, fadeInMs),
            curve,
            isCancelled: () => gen !== liveSwitchGeneration,
            onStep: (t) => {
              Spicetify.Player.setVolume(Math.max(0.01, safeVol * t));
              if (eqApi && prevEq) applyEqSweepStep(eqApi, prevEq, eqSweep, 1 - t);
            },
          });
        }

        return {
          ok: true,
          mode: 'smooth_fade',
          targetUri,
          startAtMs,
          fadeOutMs,
          fadeInMs,
          curve,
          eqSweep,
          nowPlaying: await handlers.get_now_playing(),
        };
      } finally {
        // Always restore user's original volume & EQ even on error/cancellation
        if (gen === liveSwitchGeneration) {
          try {
            Spicetify.Player.setVolume(safeVol);
          } catch {
            // ignore
          }
          if (eqApi && prevEq) {
            restoreEqSnapshot(eqApi, prevEq);
          }
        }
      }
    },

    async dj_audio_console(params = {}) {
      const { action = 'get' } = params;
      const playback = Spicetify.Platform?.SettingsAPI?.playback || null;
      const quality = Spicetify.Platform?.SettingsAPI?.quality || null;
      const social = Spicetify.Platform?.SettingsAPI?.social || null;
      const autoPlaySetting = Spicetify.Platform?.SettingsAPI?.autoPlay || null;
      const eqApi = Spicetify.Platform?.EqualizerAPI || null;
      const singAlongApi = resolvePlatformService('SingAlongAPI');
      const privateSessionApi = resolvePlatformService('PrivateSessionAPI');
      const playbackApi = resolvePlatformService('PlaybackAPI');

      if (action === 'set') {
        if (playback) {
          if (typeof params.crossfade === 'boolean' && playback.audioCrossfade?.setValue) {
            await playback.audioCrossfade.setValue(params.crossfade);
          }
          if (typeof params.crossfadeMs === 'number' && playback.audioCrossfadeMs?.setValue) {
            const ms = Math.max(0, Math.min(12000, Math.round(params.crossfadeMs)));
            await playback.audioCrossfadeMs.setValue(ms);
          }
          if (typeof params.automix === 'boolean' && playback.autoMix?.setValue) {
            await playback.autoMix.setValue(params.automix);
          }
          if (typeof params.gapless === 'boolean' && playback.gapless?.setValue) {
            await playback.gapless.setValue(params.gapless);
          }
        }

        if (singAlongApi) {
          if (typeof params.singAlongEnabled === 'boolean' && singAlongApi.setStatus) {
            await singAlongApi.setStatus(params.singAlongEnabled ? 'enabled' : 'disabled');
          }
          if (typeof params.vocalVolume === 'number' && Number.isFinite(params.vocalVolume) && singAlongApi.setVocalVolume) {
            const v = Math.max(0, Math.min(1, params.vocalVolume));
            await singAlongApi.setVocalVolume(v);
          }
        }

        if (typeof params.privateSession === 'boolean') {
          if (privateSessionApi?.setPrivateSession) {
            await privateSessionApi.setPrivateSession(params.privateSession);
          } else if (social?.privateSession?.setValue) {
            await social.privateSession.setValue(params.privateSession);
          }
        }

        if (quality) {
          if (typeof params.streamingQuality === 'number' && quality.streamingQuality?.setValue) {
            await quality.streamingQuality.setValue(Math.max(0, Math.min(5, Math.round(params.streamingQuality))));
          }
          if (typeof params.normalizeVolume === 'boolean' && quality.normalizeVolume?.setValue) {
            await quality.normalizeVolume.setValue(params.normalizeVolume);
          }
        }
        if (typeof params.autoPlay === 'boolean' && autoPlaySetting?.setValue) {
          await autoPlaySetting.setValue(params.autoPlay);
        }

        if (eqApi) {
          if (typeof params.eqEnabled === 'boolean') {
            eqApi.setEnabledState?.(params.eqEnabled);
          }
          if (typeof params.eqPreset === 'string' && params.eqPreset) {
            eqApi.setActivePreset?.(params.eqPreset);
          }
          if (params.eqBands && typeof params.eqBands === 'object') {
            const targetMap = buildEqBandTargets(params.eqBands);
            const sweepMs = Math.max(0, Math.min(10000, Math.round(params.eqSweepMs || 0)));
            if (sweepMs > 0) {
              const startSnap = await captureEqSnapshot(eqApi);
              await runAudioRamp({
                durationMs: sweepMs,
                curve: 'scurve',
                isCancelled: () => false,
                onStep: (t) => {
                  for (const [key, targetVal] of Object.entries(targetMap)) {
                    const fromVal = startSnap.gains[key] ?? 0;
                    eqApi.setFilterGain(key, Number((fromVal + (targetVal - fromVal) * t).toFixed(1)));
                  }
                },
              });
            } else {
              for (const [key, targetVal] of Object.entries(targetMap)) {
                eqApi.setFilterGain(key, targetVal);
              }
            }
          }
        }
        await sleep(100);
      }

      // Read current state
      const playbackState = {};
      if (playback) {
        for (const [label, key] of [
          ['crossfade', 'audioCrossfade'],
          ['crossfadeMs', 'audioCrossfadeMs'],
          ['automix', 'autoMix'],
          ['gapless', 'gapless'],
          ['monoAudio', 'monoAudio'],
        ]) {
          try {
            playbackState[label] = await playback[key]?.getValue?.();
          } catch {
            playbackState[label] = null;
          }
        }
      }

      let singAlongState = null;
      if (singAlongApi) {
        try {
          singAlongState = {
            supported: Boolean(singAlongApi.getCapabilities?.()?.isSupported),
            status: await singAlongApi.getStatus?.(),
          };
        } catch {
          singAlongState = { supported: false, status: null };
        }
      }

      let privateSession = null;
      try {
        if (privateSessionApi?._scrobble?.getIncognitoMode) {
          const inc = await privateSessionApi._scrobble.getIncognitoMode({});
          if (typeof inc?.incognitoMode === 'boolean') privateSession = inc.incognitoMode;
        }
        if (privateSession === null && social?.privateSession?.getValue) {
          privateSession = await social.privateSession.getValue();
        }
      } catch {
        privateSession = null;
      }

      const qualityState = {};
      if (quality) {
        for (const key of ['streamingQuality', 'downloadAudioQuality', 'normalizeVolume', 'autoAdjustQuality', 'volumeLevel']) {
          try {
            if (quality[key]?.getValue) qualityState[key] = await quality[key].getValue();
          } catch {
            qualityState[key] = null;
          }
        }
      }
      try {
        if (autoPlaySetting?.getValue) qualityState.autoPlay = await autoPlaySetting.getValue();
      } catch {
        // optional
      }

      let playbackTelemetry = null;
      try {
        const info = await playbackApi?.getPlaybackInfo?.();
        if (info) {
          playbackTelemetry = {
            playing: Boolean(info.playing),
            codecName: info.codecName || null,
            fileType: info.fileType || null,
            fileBitrate: info.fileBitrate || null,
            playbackSpeed: info.playbackSpeed || null,
            loudness: info.hasLoudness ? info.loudness : null,
            gainAdjustment: info.gainAdjustment ?? null,
          };
        }
      } catch {
        // optional
      }

      let eqState = null;
      if (eqApi) {
        const active = eqApi.getActivePreset?.() || null;
        let enabled = null;
        try {
          enabled = await eqApi.enabledValue?.getValue?.();
        } catch {
          enabled = null;
        }
        eqState = {
          enabled,
          presetKey: active?.key || null,
          displayName: active?.displayName || null,
          bands: (active?.filters || []).map((f) => ({
            frequency: f.frequency,
            key: f.key,
            gainDb: f.gain,
          })),
        };
      }

      return {
        ok: true,
        action,
        playback: playbackState,
        singAlong: singAlongState,
        privateSession,
        quality: qualityState,
        playbackInfo: playbackTelemetry,
        equalizer: eqState,
      };
    },

    async dj_batch_playlist_features({ playlistUri, offset = 0, limit = 50 } = {}) {
      if (!playlistUri) throw new Error('playlistUri is required');
      const page = await handlers.get_playlist_tracks({ playlistUri, offset, limit });
      const mixApi = getPlaylistMixingApi();
      const metaExt = getMetadataExtensionsApi(mixApi);

      const tracks = page.items || page.tracks || [];
      const trackUris = tracks.map((t) => t.uri).filter((u) => u && u.startsWith('spotify:track:'));

      // Batch fetch AUDIO_ATTRIBUTES_V2 (222) and MIXABILITY (219) in chunks of 20
      const attrMap = new Map();
      const mixMap = new Map();
      if (metaExt?.fetch && trackUris.length > 0) {
        const CHUNK = 20;
        for (let i = 0; i < trackUris.length; i += CHUNK) {
          const chunk = trackUris.slice(i, i + CHUNK);
          const tuples = [];
          for (const u of chunk) {
            tuples.push([u, 222], [u, 219]);
          }
          try {
            const res = await metaExt.fetch(...tuples);
            for (const u of chunk) {
              if (res?.[u]?.[222]) attrMap.set(u, res[u][222]);
              if (res?.[u]?.[219]) mixMap.set(u, res[u][219]);
            }
          } catch {
            // Fallback per-track in parallel if batch call rejects
            await Promise.allSettled(
              chunk.map(async (u) => {
                const one = await fetchTrackMetadataExtensions(metaExt, u, [222, 219]);
                if (one[222]) attrMap.set(u, one[222]);
                if (one[219]) mixMap.set(u, one[219]);
              })
            );
          }
        }
      }

      const enriched = tracks.map((t) => {
        const attr = attrMap.get(t.uri);
        const mix = mixMap.get(t.uri);
        return {
          index: t.index,
          uri: t.uri,
          uid: t.uid,
          name: t.name,
          artists: t.artists,
          durationMs: t.durationMs,
          bpm: Number.isFinite(attr?.bpm) ? Number(attr.bpm.toFixed(2)) : null,
          key: attr?.key?.key
            ? `${attr.key.key}${
                attr.key.camelotKey?.value
                  ? attr.key.camelotKey.value.endsWith('A')
                    ? ' Minor'
                    : ' Major'
                  : attr.key.mode === 1
                    ? ' Minor'
                    : ' Major'
              }`
            : null,
          camelot: attr?.key?.camelotKey?.value || null,
          mixable: mix?.mixable ?? null,
        };
      });

      return {
        playlist: {
          uri: page.playlist?.uri || playlistUri,
          name: page.playlist?.name || null,
          totalLength: page.total ?? page.playlist?.totalLength ?? enriched.length,
          offset: page.offset ?? offset,
          limit: page.limit ?? limit,
        },
        tracks: enriched,
      };
    },

    // =========================================================
    // 5. Discovery, Knowledge Graph & Personal Taste (v0.3 Phase 2)
    // =========================================================

    async get_recommendations({
      mode = 'track_radio',
      trackUri,
      playlistUri,
      artistUri,
      limit = 20,
      skipUris = [],
    } = {}) {
      const clampedLimit = Math.max(1, Math.min(50, Number(limit) || 20));
      const nowUri = Spicetify.Platform?.PlayerAPI?.getState?.()?.item?.uri || null;
      const targetTrackUri = trackUri || nowUri;

      if (mode === 'track_radio') {
        if (!targetTrackUri) throw new Error('trackUri is required (or start playing a track).');
        const radio = await Spicetify.CosmosAsync.get(
          `https://spclient.wg.spotify.com/inspiredby-mix/v2/seed_to_playlist/${targetTrackUri}?response-format=json`
        );
        const radioUri = radio?.mediaItems?.[0]?.uri;
        if (!radioUri) throw new Error(`Spotify did not return a radio playlist for ${targetTrackUri}`);
        const tracksPage = await handlers.get_playlist_tracks({ playlistUri: radioUri, offset: 0, limit: clampedLimit });
        return {
          ok: true,
          mode,
          seedUri: targetTrackUri,
          radioPlaylistUri: radioUri,
          tracks: tracksPage.items || [],
        };
      }

      if (mode === 'similar_tracks') {
        if (!targetTrackUri) throw new Error('trackUri is required (or start playing a track).');
        const data = await runGraphQLQuery('internalLinkRecommenderTrack', { uri: targetTrackUri });
        const rawItems = data?.seoRecommendedTrack?.items || [];
        const tracks = rawItems.slice(0, clampedLimit).map((entry) => {
          const d = entry?.data || entry;
          return {
            uri: d?.uri || null,
            name: d?.name || null,
            artists: (d?.artists?.items || []).map((a) => ({
              name: a?.profile?.name || a?.name || null,
              uri: a?.uri || null,
            })),
            album: d?.albumOfTrack
              ? { name: d.albumOfTrack.name || null, uri: d.albumOfTrack.uri || null }
              : null,
            durationMs: d?.duration?.totalMilliseconds ?? null,
          };
        });
        return { ok: true, mode, seedUri: targetTrackUri, tracks };
      }

      if (mode === 'similar_albums') {
        if (!targetTrackUri) throw new Error('trackUri is required (or start playing a track).');
        const data = await runGraphQLQuery('similarAlbumsBasedOnThisTrack', {
          uri: targetTrackUri,
          limit: clampedLimit,
          albumsOnly: true,
        });
        const rawItems = data?.seoRecommendedTrackAlbum?.items || [];
        const albums = rawItems.slice(0, clampedLimit).map((entry) => {
          const d = entry?.data || entry;
          return {
            uri: d?.uri || null,
            name: d?.name || null,
            artists: (d?.artists?.items || []).map((a) => ({
              name: a?.profile?.name || a?.name || null,
              uri: a?.uri || null,
            })),
            releaseYear: d?.date?.year ?? null,
            type: d?.type || null,
          };
        });
        return { ok: true, mode, seedUri: targetTrackUri, albums };
      }

      if (mode === 'playlist') {
        if (!playlistUri) throw new Error('playlistUri is required for mode="playlist".');
        const skipIds = (skipUris || []).map((u) => (u.includes(':') ? u.split(':').pop() : u));
        const recTracks = await Spicetify.Platform.PlaylistAPI.getRecommendedTracks(playlistUri, skipIds, clampedLimit);
        const tracks = (recTracks || []).map((t) => ({
          uri: t.uri || null,
          name: t.name || null,
          artists: (t.artists || []).map((a) => ({ name: a.name || null, uri: a.uri || null })),
          album: t.album ? { name: t.album.name || null, uri: t.album.uri || null } : null,
          durationMs: t.duration_ms ?? t.duration?.milliseconds ?? null,
        }));
        return { ok: true, mode, playlistUri, tracks };
      }

      if (mode === 'artist_related') {
        if (!artistUri) throw new Error('artistUri is required for mode="artist_related".');
        const data = await runGraphQLQuery('queryArtistRelated', { uri: artistUri });
        const au = data?.artistUnion || {};
        const items = au?.relatedContent?.relatedArtists?.items || [];
        const artists = items.slice(0, clampedLimit).map((a) => ({
          uri: a.uri || null,
          name: a.profile?.name || a.name || null,
        }));
        return {
          ok: true,
          mode,
          seedArtist: { uri: artistUri, name: au.profile?.name || null },
          relatedArtists: artists,
        };
      }

      throw new Error(`Unsupported get_recommendations mode: ${mode}`);
    },

    async get_music_info({ type = 'track', uri, includeDiscography = false, limit = 30, offset = 0 } = {}) {
      const clampedLimit = Math.max(1, Math.min(100, Number(limit) || 30));

      if (type === 'track') {
        const targetUri = uri || Spicetify.Platform?.PlayerAPI?.getState?.()?.item?.uri;
        if (!targetUri) throw new Error('track uri is required (or start playing a track).');
        const [trackData, creditsData] = await Promise.all([
          runGraphQLQuery('getTrack', { uri: targetUri }),
          runGraphQLQuery('queryTrackCreditsGroupedModal', {
            trackUri: targetUri,
            contributorsLimit: 100,
            contributorsOffset: 0,
          }).catch(() => null),
        ]);
        const t = trackData?.trackUnion || {};
        const contributors = creditsData?.trackUnion?.creditsTrait?.contributors?.items || [];
        const creditsByGroup = {};
        for (const c of contributors) {
          const grp = c.roleGroup?.name || c.role || 'Other';
          if (!creditsByGroup[grp]) creditsByGroup[grp] = [];
          creditsByGroup[grp].push({ name: c.name || null, role: c.role || null, uri: c.uri || null });
        }
        return {
          ok: true,
          type: 'track',
          uri: t.uri || targetUri,
          name: t.name || null,
          artists: (t.firstArtist?.items || t.artists?.items || []).map((a) => ({
            uri: a.uri || null,
            name: a.profile?.name || a.name || null,
          })),
          otherArtists: (t.otherArtists?.items || []).map((a) => ({
            uri: a.uri || null,
            name: a.profile?.name || a.name || null,
          })),
          album: t.albumOfTrack
            ? {
                uri: t.albumOfTrack.uri || null,
                name: t.albumOfTrack.name || null,
                releaseDate: t.albumOfTrack.date?.isoString || null,
              }
            : null,
          durationMs: t.duration?.totalMilliseconds ?? null,
          playcount: t.playcount ? Number(t.playcount) : null,
          saved: Boolean(t.saved),
          playable: t.playability?.playable ?? null,
          credits: creditsByGroup,
        };
      }

      if (type === 'artist') {
        if (!uri) throw new Error('artist uri is required for type="artist".');
        const [overviewData, discogData] = await Promise.all([
          runGraphQLQuery('queryArtistOverview', { uri, locale: '' }),
          includeDiscography
            ? runGraphQLQuery('queryArtistDiscographyAll', {
                uri,
                offset,
                limit: clampedLimit,
                order: 'DATE_DESC',
              }).catch(() => null)
            : Promise.resolve(null),
        ]);
        const au = overviewData?.artistUnion || {};
        const topTracks = (au.discography?.topTracks?.items || []).map((it) => {
          const tr = it.track || it;
          return {
            uri: tr.uri || null,
            name: tr.name || null,
            playcount: tr.playcount ? Number(tr.playcount) : null,
            durationMs: tr.duration?.totalMilliseconds ?? null,
            album: tr.albumOfTrack ? { uri: tr.albumOfTrack.uri || null, name: tr.albumOfTrack.name || null } : null,
          };
        });
        const mapReleases = (list) =>
          (list || []).flatMap((g) => (g.releases?.items || [g]).map((r) => ({
            uri: r.uri || null,
            name: r.name || null,
            type: r.type || null,
            releaseYear: r.date?.year ?? null,
            releaseDate: r.date?.isoString || null,
            totalTracks: r.tracks?.totalCount ?? null,
          })));
        return {
          ok: true,
          type: 'artist',
          uri: au.uri || uri,
          name: au.profile?.name || null,
          verified: Boolean(au.profile?.verified),
          followers: au.stats?.followers ?? null,
          monthlyListeners: au.stats?.monthlyListeners ?? null,
          worldRank: au.stats?.worldRank ?? null,
          topTracks,
          albums: mapReleases(au.discography?.albums?.items).slice(0, 15),
          singles: mapReleases(au.discography?.singles?.items).slice(0, 15),
          relatedArtists: (au.relatedContent?.relatedArtists?.items || []).slice(0, 12).map((a) => ({
            uri: a.uri || null,
            name: a.profile?.name || null,
          })),
          ...(discogData
            ? { discographyAll: mapReleases(discogData?.artistUnion?.discography?.all?.items) }
            : {}),
        };
      }

      if (type === 'album') {
        if (!uri) throw new Error('album uri is required for type="album".');
        const data = await runGraphQLQuery('getAlbum', { uri, locale: '', offset, limit: clampedLimit });
        const al = data?.albumUnion || {};
        const tracks = (al.tracksV2?.items || al.tracks?.items || []).map((entry, i) => {
          const tr = entry.track || entry;
          return {
            index: offset + i,
            discNumber: tr.discNumber ?? 1,
            trackNumber: tr.trackNumber ?? offset + i + 1,
            uri: tr.uri || null,
            name: tr.name || null,
            durationMs: tr.duration?.totalMilliseconds ?? null,
            playcount: tr.playcount ? Number(tr.playcount) : null,
            artists: (tr.artists?.items || []).map((a) => ({
              uri: a.uri || null,
              name: a.profile?.name || a.name || null,
            })),
          };
        });
        return {
          ok: true,
          type: 'album',
          uri: al.uri || uri,
          name: al.name || null,
          artists: (al.artists?.items || []).map((a) => ({
            uri: a.uri || null,
            name: a.profile?.name || a.name || null,
          })),
          label: al.label || null,
          releaseDate: al.date?.isoString || null,
          saved: Boolean(al.saved),
          totalTracks: al.tracksV2?.totalCount ?? al.tracks?.totalCount ?? tracks.length,
          tracks,
        };
      }

      throw new Error(`Unsupported get_music_info type: ${type}`);
    },

    async get_user_taste({ mode = 'top_content', timeRange = 'short_term', limit = 20 } = {}) {
      const clampedLimit = Math.max(1, Math.min(50, Number(limit) || 20));

      if (mode === 'top_content') {
        const rangeMap = { short_term: 'SHORT_TERM', medium_term: 'MEDIUM_TERM', long_term: 'LONG_TERM' };
        const gqlRange = rangeMap[timeRange] || 'SHORT_TERM';
        const data = await runGraphQLQuery('userTopContent', {
          includeTopArtists: true,
          topArtistsInput: { offset: 0, limit: clampedLimit, sortBy: 'AFFINITY', timeRange: gqlRange },
          includeTopTracks: true,
          topTracksInput: { offset: 0, limit: clampedLimit, sortBy: 'AFFINITY', timeRange: gqlRange },
        });
        const profile = data?.me?.profile || {};
        const topArtists = (profile.topArtists?.items || []).map((it) => {
          const d = it?.data || it;
          return { uri: d?.uri || null, name: d?.profile?.name || d?.name || null };
        });
        const topTracks = (profile.topTracks?.items || []).map((it) => {
          const d = it?.data || it;
          return {
            uri: d?.uri || null,
            name: d?.name || null,
            artists: (d?.artists?.items || []).map((a) => ({
              uri: a?.uri || null,
              name: a?.profile?.name || a?.name || null,
            })),
            album: d?.albumOfTrack ? { uri: d.albumOfTrack.uri || null, name: d.albumOfTrack.name || null } : null,
            durationMs: d?.duration?.totalMilliseconds ?? null,
          };
        });
        return { ok: true, mode, timeRange: gqlRange, topArtists, topTracks };
      }

      if (mode === 'recent_history') {
        const ph = resolvePlatformService('PlayHistoryAPI');
        const rp = resolvePlatformService('RecentlyPlayedAPI');
        let tracks = [];
        let contexts = [];
        if (ph?.getContents) {
          try {
            const res = await ph.getContents();
            const items = Array.isArray(res) ? res : res?.items || [];
            tracks = items.slice(0, clampedLimit).map((t) => ({
              uri: t.uri || null,
              name: t.name || null,
              artists: (t.artists || []).map((a) => ({ name: a.name || null, uri: a.uri || null })),
              album: t.album ? { name: t.album.name || null, uri: t.album.uri || null } : null,
              durationMs: t.duration?.milliseconds ?? t.durationMs ?? null,
              contextUri: t.context?.uri || null,
            }));
          } catch {
            // fallback below
          }
        }
        if (rp?.getContexts) {
          try {
            const ctx = await rp.getContexts();
            contexts = (Array.isArray(ctx) ? ctx : ctx?.items || []).slice(0, clampedLimit).map((c) => ({
              uri: c.uri || null,
              name: c.name || null,
              type: c.type || null,
            }));
          } catch {
            // optional
          }
        }
        return { ok: true, mode, tracks, contexts };
      }

      if (mode === 'whats_new') {
        const data = await runGraphQLQuery('queryWhatsNewFeed', {
          offset: 0,
          limit: clampedLimit,
          onlyUnPlayedItems: false,
          includedContentTypes: ['ALBUM'],
        });
        const items = (data?.whatsNewFeedItems?.items || []).map((entry) => {
          const d = entry?.content?.data || entry?.data || {};
          return {
            uri: d.uri || null,
            name: d.name || null,
            type: d.type || d.__typename || null,
            releaseDate: d.date?.isoString || null,
            artists: (d.artists?.items || []).map((a) => ({
              uri: a.uri || null,
              name: a.profile?.name || a.name || null,
            })),
          };
        });
        return { ok: true, mode, releases: items };
      }

      if (mode === 'friend_activity') {
        const bf = resolvePlatformService('BuddyFeedAPI');
        if (!bf?.fetchFriendActivity) throw new Error('BuddyFeedAPI is not available on this Spotify client.');
        const res = await bf.fetchFriendActivity();
        const friends = (res?.friends || res || []).slice(0, clampedLimit).map((f) => ({
          user: f.user?.name || null,
          userUri: f.user?.uri || null,
          timestamp: f.timestamp || null,
          track: f.track
            ? {
                uri: f.track.uri || null,
                name: f.track.name || null,
                artist: f.track.artist?.name || null,
                contextName: f.track.context?.name || null,
              }
            : null,
        }));
        return { ok: true, mode, friends };
      }

      throw new Error(`Unsupported get_user_taste mode: ${mode}`);
    },

    async prompted_playlist({
      action = 'suggestions',
      prompt,
      playlistUri,
      isPrivate = false,
      refreshMetadata = false,
      clonedFromPlaylistUri,
    } = {}) {
      const pp = resolvePlatformService('PromptedPlaylistsAPI');
      if (!pp) throw new Error('PromptedPlaylistsAPI is not available on this Spotify client or account.');

      if (action === 'suggestions') {
        const raw = await pp.getSuggestions();
        const categories = (raw?.suggestion || []).map((cat) => ({
          category: cat.displayText || null,
          prompts: (cat.suggestionChild || []).map((c) => ({
            id: c.suggestionChildId || null,
            text: c.displayText || null,
          })),
        }));
        return { ok: true, action, categories };
      }

      if (action === 'create') {
        if (!prompt) throw new Error('prompt is required for action="create".');
        const res = await pp.writePrompt(prompt, Boolean(refreshMetadata), Boolean(isPrivate), clonedFromPlaylistUri || '');
        return { ok: true, action, prompt, playlistUri: res?.playlistUri || null };
      }

      if (action === 'edit') {
        if (!playlistUri || !prompt) throw new Error('playlistUri and prompt are required for action="edit".');
        const res = await pp.editPrompt(playlistUri, prompt);
        return { ok: true, action, playlistUri, prompt, result: res || null };
      }

      if (action === 'refresh') {
        if (!playlistUri) throw new Error('playlistUri is required for action="refresh".');
        await pp.refreshPlaylist(playlistUri);
        return { ok: true, action, playlistUri };
      }

      throw new Error(`Unsupported prompted_playlist action: ${action}`);
    },

    // =========================================================
    // 6. Pro Queue, Playlist Editing & Library Power Tools (v0.3 Phase 3)
    // =========================================================

    async manage_queue({ action, uris, items, target, position = 'after' } = {}) {
      const player = Spicetify.Platform?.PlayerAPI;
      if (!player) throw new Error('PlayerAPI is not available.');

      if (action === 'play_next') {
        if (!Array.isArray(uris) || uris.length === 0) throw new Error('uris is required for action="play_next".');
        await player.playAsNextInQueue(uris.map((uri) => ({ uri })));
        return { ok: true, action, count: uris.length, uris };
      }

      if (action === 'insert') {
        if (!Array.isArray(uris) || uris.length === 0) throw new Error('uris is required for action="insert".');
        if (!target?.uri) throw new Error('target ({ uri, uid? }) is required for action="insert".');
        const loc = position === 'before' ? { before: target } : { after: target };
        await player.insertIntoQueue(uris.map((uri) => ({ uri })), loc);
        return { ok: true, action, count: uris.length, position, target };
      }

      if (action === 'remove') {
        const list =
          Array.isArray(items) && items.length > 0
            ? items
            : Array.isArray(uris) && uris.length > 0
              ? uris.map((uri) => ({ uri }))
              : null;
        if (!list) throw new Error('items or uris is required for action="remove".');
        await player.removeFromQueue(list);
        return { ok: true, action, removedCount: list.length };
      }

      if (action === 'reorder') {
        if (!Array.isArray(items) || items.length === 0) throw new Error('items ([{ uri, uid }]) is required for action="reorder".');
        if (!target?.uri) throw new Error('target ({ uri, uid? }) is required for action="reorder".');
        const loc = position === 'before' ? { before: target } : { after: target };
        await player.reorderQueue(items, loc);
        return { ok: true, action, movedCount: items.length, position, target };
      }

      if (action === 'clear') {
        await player.clearQueue();
        return { ok: true, action };
      }

      throw new Error(`Unsupported manage_queue action: ${action}`);
    },

    async edit_playlist({
      action,
      playlistUri,
      name,
      description,
      uids,
      orderedUids,
      targetUid,
      position = 'before',
      folderName,
      folderUri,
      targetFolderUri,
    } = {}) {
      const playlistApi = Spicetify.Platform?.PlaylistAPI;
      const rootlistApi = Spicetify.Platform?.RootlistAPI;
      const libraryApi = Spicetify.Platform?.LibraryAPI;

      if (action === 'reorder') {
        if (!playlistUri) throw new Error('playlistUri is required for action="reorder".');
        if (Array.isArray(orderedUids) && orderedUids.length > 0) {
          // Move tracks in reverse into "before: start" so final sequence matches orderedUids exactly
          const reversed = [...orderedUids].reverse();
          for (let i = 0; i < reversed.length; i += 50) {
            const batch = reversed.slice(i, i + 50).map((uid) => ({ uid }));
            await playlistApi.move(playlistUri, batch, { before: 'start' });
          }
          return { ok: true, action, playlistUri, reorderedCount: orderedUids.length };
        }
        if (!Array.isArray(uids) || uids.length === 0) {
          throw new Error('Either uids (partial move) or orderedUids (full reorder) is required.');
        }
        let loc;
        if (targetUid === 'start') loc = { before: 'start' };
        else if (targetUid === 'end' || !targetUid) loc = { after: 'end' };
        else loc = position === 'after' ? { after: { uid: targetUid } } : { before: { uid: targetUid } };
        await playlistApi.move(playlistUri, uids.map((uid) => ({ uid })), loc);
        return { ok: true, action, playlistUri, movedCount: uids.length, location: loc };
      }

      if (action === 'update_details') {
        if (!playlistUri) throw new Error('playlistUri is required for action="update_details".');
        const details = {};
        if (name !== undefined) details.name = name;
        if (description !== undefined) details.description = description;
        if (Object.keys(details).length === 0) throw new Error('Provide name and/or description to update.');
        await playlistApi.updateDetails(playlistUri, details);
        return { ok: true, action, playlistUri, updated: details };
      }

      if (action === 'pin' || action === 'unpin') {
        if (!playlistUri) throw new Error('playlistUri is required.');
        if (action === 'pin') await libraryApi.pin(playlistUri);
        else await libraryApi.unpin(playlistUri);
        return { ok: true, action, playlistUri };
      }

      if (action === 'create_folder') {
        if (!folderName) throw new Error('folderName is required for action="create_folder".');
        const loc = targetFolderUri ? { after: { uri: targetFolderUri } } : { before: 'start' };
        const res = await rootlistApi.createFolder(folderName, loc);
        return { ok: true, action, folderName, folderUri: res?.uri || null };
      }

      if (action === 'rename_folder') {
        if (!folderUri || !folderName) throw new Error('folderUri and folderName are required for action="rename_folder".');
        await rootlistApi.renameFolder({ uri: folderUri }, folderName);
        return { ok: true, action, folderUri, folderName };
      }

      if (action === 'move_to_folder') {
        const itemUri = playlistUri || folderUri;
        if (!itemUri) throw new Error('playlistUri or folderUri is required for action="move_to_folder".');
        const loc = targetFolderUri ? { after: { uri: targetFolderUri } } : { before: 'start' };
        await rootlistApi.move([{ uri: itemUri }], loc);
        return { ok: true, action, itemUri, targetFolderUri: targetFolderUri || 'root' };
      }

      throw new Error(`Unsupported edit_playlist action: ${action}`);
    },

    async manage_library({ action = 'list', source = 'albums', uris, offset = 0, limit = 30 } = {}) {
      const libraryApi = Spicetify.Platform?.LibraryAPI;
      const followApi = resolvePlatformService('FollowAPI');
      const localFilesApi = resolvePlatformService('LocalFilesAPI');
      const clampedLimit = Math.max(1, Math.min(100, Number(limit) || 30));

      if (action === 'list') {
        if (source === 'local_files') {
          if (!localFilesApi?.getTracks) throw new Error('LocalFilesAPI is not available.');
          const raw = await localFilesApi.getTracks();
          const all = Array.isArray(raw) ? raw : raw?.items || [];
          const items = all.slice(offset, offset + clampedLimit).map((t, i) => ({
            index: offset + i,
            uri: t.uri || null,
            name: t.name || null,
            artists: (t.artists || []).map((a) => a.name || a),
            album: t.album?.name || null,
            durationMs: t.duration?.milliseconds ?? t.durationMs ?? null,
          }));
          return { ok: true, action, source, total: all.length, items };
        }

        const filterIdsBySource = {
          albums: ['0'],
          artists: ['1'],
          playlists: ['2'],
          all: [],
        };
        const filters = filterIdsBySource[source] ?? [];
        const res = await libraryApi.getContents({ filters, offset, limit: clampedLimit });
        const items = (res?.items || []).map((it) => ({
          type: it.type || null,
          uri: it.uri || null,
          name: it.name || null,
          artists: (it.artists || []).map((a) => ({ name: a.name || null, uri: a.uri || null })),
          owner: it.owner?.name || it.owner?.displayName || null,
          pinned: Boolean(it.pinned),
        }));
        return {
          ok: true,
          action,
          source,
          total: res?.unfilteredTotalLength ?? res?.totalLength ?? items.length,
          items,
        };
      }

      if (!Array.isArray(uris) || uris.length === 0) {
        throw new Error(`uris is required for action="${action}".`);
      }

      if (action === 'save') {
        await libraryApi.add({ uris });
        return { ok: true, action, count: uris.length, uris };
      }
      if (action === 'remove') {
        await libraryApi.remove({ uris });
        return { ok: true, action, count: uris.length, uris };
      }
      if (action === 'contains') {
        const flags = await libraryApi.contains(...uris);
        return {
          ok: true,
          action,
          results: uris.map((uri, i) => ({ uri, saved: Boolean(Array.isArray(flags) ? flags[i] : flags) })),
        };
      }
      if (action === 'follow' || action === 'unfollow' || action === 'is_following') {
        const userUris = uris.filter((u) => u.startsWith('spotify:user:'));
        const otherUris = uris.filter((u) => !u.startsWith('spotify:user:'));
        if (action === 'follow') {
          if (userUris.length && followApi?.followUsers) await followApi.followUsers(userUris);
          if (otherUris.length) await libraryApi.add({ uris: otherUris });
          return { ok: true, action, uris };
        }
        if (action === 'unfollow') {
          if (userUris.length && followApi?.unfollowUsers) await followApi.unfollowUsers(userUris);
          if (otherUris.length) await libraryApi.remove({ uris: otherUris });
          return { ok: true, action, uris };
        }
        const out = [];
        if (userUris.length && followApi?.isFollowing) {
          const flags = await followApi.isFollowing(userUris);
          userUris.forEach((uri, i) => out.push({ uri, following: Boolean(flags?.[i]) }));
        }
        if (otherUris.length) {
          const flags = await libraryApi.contains(...otherUris);
          otherUris.forEach((uri, i) => out.push({ uri, following: Boolean(Array.isArray(flags) ? flags[i] : flags) }));
        }
        return { ok: true, action, results: out };
      }

      throw new Error(`Unsupported manage_library action: ${action}`);
    },

    // =========================================================
    // 7. Multi-Device Connect, Audio Output Hardware & Spotify Jam (v0.3 Phase 4)
    // =========================================================

    async manage_devices_and_jam({ action = 'list_devices', deviceId, audioDeviceId, exclusiveMode } = {}) {
      const connectDevices = resolvePlatformService('ConnectDevicesAPI');
      const connectTransfer = resolvePlatformService('ConnectTransferAPI') || resolvePlatformService('ConnectAPI');
      const audioOutputs = resolvePlatformService('AudioOutputDevicesAPI');
      const exclusiveApi = resolvePlatformService('ExclusiveModeAPI');
      const socialConnect = resolvePlatformService('SocialConnectAPI');

      if (action === 'list_devices') {
        const devices = (await connectDevices?.getDevices?.()) || connectDevices?.state?.devices || [];
        const active = connectDevices?.getActiveDevice?.() || null;
        return {
          ok: true,
          action,
          activeDeviceId: active?.id || null,
          devices: devices.map((d) => ({
            id: d.id,
            name: d.name,
            type: d.type,
            isActive: Boolean(d.isActive),
            isLocal: Boolean(d.isLocal),
            volume: d.volume ?? null,
            brand: d.brandDisplayName || null,
            model: d.modelDisplayName || null,
            losslessSupported: Boolean(d.losslessSupport?.fullySupported),
          })),
        };
      }

      if (action === 'transfer_playback') {
        if (!deviceId) throw new Error('deviceId is required for action="transfer_playback".');
        if (!connectTransfer?.transferPlayback) throw new Error('ConnectTransferAPI is not available.');
        await connectTransfer.transferPlayback(deviceId);
        await sleep(200);
        return { ok: true, action, deviceId };
      }

      if (action === 'pull_to_local') {
        if (connectTransfer?.pullToLocalDevice) await connectTransfer.pullToLocalDevice();
        else if (connectTransfer?.pullToLocal) await connectTransfer.pullToLocal();
        else if (connectTransfer?.transferPlayback) await connectTransfer.transferPlayback('local_device');
        else throw new Error('ConnectTransferAPI is not available.');
        await sleep(200);
        return { ok: true, action };
      }

      if (action === 'list_audio_outputs') {
        const devs = (await audioOutputs?.getDevices?.()) || audioOutputs?.devices || [];
        let exclusiveEnabled = null;
        let selectedDevice = null;
        try {
          exclusiveEnabled = await exclusiveApi?.getExclusiveModeEnabled?.();
          selectedDevice = await exclusiveApi?.getSelectedAudioOutputDevice?.();
        } catch {
          // optional
        }
        return {
          ok: true,
          action,
          exclusiveModeEnabled: exclusiveEnabled,
          selectedAudioDevice: selectedDevice,
          devices: devs.map((d) => ({
            id: d.id,
            name: d.name,
            fullName: d.fullName || d.name,
            terminalType: d.terminalType || null,
            transportType: d.transportType || null,
            isDefault: Boolean(d.isDefaultDevice),
          })),
        };
      }

      if (action === 'set_audio_output') {
        if (!audioDeviceId) throw new Error('audioDeviceId is required for action="set_audio_output".');
        if (!exclusiveApi?.setSelectedAudioOutputDevice) {
          throw new Error('ExclusiveModeAPI.setSelectedAudioOutputDevice is not available.');
        }
        await exclusiveApi.setSelectedAudioOutputDevice(audioDeviceId);
        return { ok: true, action, audioDeviceId };
      }

      if (action === 'set_exclusive_mode') {
        if (typeof exclusiveMode !== 'boolean') {
          throw new Error('exclusiveMode (boolean) is required for action="set_exclusive_mode".');
        }
        if (!exclusiveApi?.setExclusiveModeEnabled) {
          throw new Error('ExclusiveModeAPI.setExclusiveModeEnabled is not available.');
        }
        await exclusiveApi.setExclusiveModeEnabled(exclusiveMode);
        return { ok: true, action, exclusiveMode };
      }

      if (action === 'jam_status') {
        if (!socialConnect) throw new Error('SocialConnectAPI is not available.');
        const session = socialConnect.getCurrentSession?.() || null;
        return {
          ok: true,
          action,
          enabled: Boolean(socialConnect.getEnabled?.()),
          active: Boolean(session),
          session: session
            ? {
                sessionId: session.sessionId || null,
                joinSessionUri: session.joinSessionUri || null,
                isHost: Boolean(session.isSessionOwner),
                membersCount: session.sessionMembers?.length ?? null,
                members: (session.sessionMembers || []).map((m) => ({
                  id: m.id || null,
                  displayName: m.displayName || m.username || null,
                })),
              }
            : null,
        };
      }

      if (action === 'jam_create') {
        if (!socialConnect?.createSession) throw new Error('SocialConnectAPI.createSession is not available.');
        const session = await socialConnect.createSession();
        let inviteLink = null;
        try {
          inviteLink = await socialConnect.getShortInviteLink?.();
        } catch {
          // optional
        }
        return {
          ok: true,
          action,
          sessionId: session?.sessionId || null,
          joinSessionUri: session?.joinSessionUri || null,
          inviteLink,
        };
      }

      if (action === 'jam_invite_link') {
        if (!socialConnect?.getShortInviteLink) throw new Error('SocialConnectAPI.getShortInviteLink is not available.');
        const inviteLink = await socialConnect.getShortInviteLink();
        return { ok: true, action, inviteLink };
      }

      if (action === 'jam_leave') {
        if (!socialConnect?.leaveSession) throw new Error('SocialConnectAPI.leaveSession is not available.');
        const left = await socialConnect.leaveSession();
        return { ok: true, action, left: Boolean(left) };
      }

      if (action === 'jam_end') {
        if (!socialConnect?.deleteSession) throw new Error('SocialConnectAPI.deleteSession is not available.');
        const ended = await socialConnect.deleteSession();
        return { ok: true, action, ended: Boolean(ended) };
      }

      throw new Error(`Unsupported manage_devices_and_jam action: ${action}`);
    },
  };

  // =========================================================
  // AI DJ Internal Helpers
  // =========================================================

  let liveSwitchGeneration = 0;

  const EQ_BAND_KEYS = {
    hz60: 'audio.equalizer.low_shelf_gain_v2',
    hz150: 'audio.equalizer.low_peak_gain_v2',
    hz400: 'audio.equalizer.low_mid_peak_gain_v2',
    hz1000: 'audio.equalizer.high_mid_peak_gain_v2',
    hz2400: 'audio.equalizer.high_peak_gain_v2',
    hz15000: 'audio.equalizer.high_shelf_gain_v2',
  };

  function getPlaylistMixingApi() {
    let api = Spicetify.Platform?.PlaylistMixingAPI || null;
    if (!api && Spicetify.Platform?.Registry?.resolve) {
      try {
        api = Spicetify.Platform.Registry.resolve(Symbol.for('PlaylistMixingAPI'));
      } catch {
        api = null;
      }
    }
    return api;
  }

  function requirePlaylistMixingApi() {
    const api = getPlaylistMixingApi();
    if (!api) {
      throw new Error('PlaylistMixingAPI is not available on this Spotify client version or account.');
    }
    return api;
  }

  function getMetadataExtensionsApi(mixApi) {
    if (mixApi?._metadataExtensionsAPI) return mixApi._metadataExtensionsAPI;
    if (Spicetify.Platform?.Registry?.resolve) {
      try {
        return Spicetify.Platform.Registry.resolve(Symbol.for('MetadataExtensions'));
      } catch {
        return null;
      }
    }
    return null;
  }

  async function fetchTrackMetaFallback(trackUri, trackId) {
    // Prefer Spotify internal GraphQL getTrack (verified 100% reliable on Desktop 1.3.9!)
    try {
      const gql = await runGraphQLQuery('getTrack', { uri: trackUri });
      const tu = gql?.trackUnion;
      if (tu?.name) {
        const artists = [...(tu.firstArtist?.items || []), ...(tu.otherArtists?.items || [])].map((a) => ({
          name: a.profile?.name || a.name || null,
          uri: a.uri || null,
        }));
        return {
          uri: tu.uri || trackUri,
          name: tu.name,
          artists,
          durationMs: tu.duration?.totalMilliseconds ?? null,
        };
      }
    } catch {
      // fall through
    }
    // Fallback: Spotify internal spclient metadata/4 (no Web API OAuth/rate-limit issues)
    try {
      const hexId = Spicetify.URI.idToHex?.(trackId);
      if (hexId) {
        const meta = await Spicetify.CosmosAsync.get(
          `https://spclient.wg.spotify.com/metadata/4/track/${hexId}?market=from_token`
        );
        if (meta?.name) {
          return {
            uri: trackUri,
            name: meta.name,
            artists: (meta.artist || []).map((a) => ({
              name: a.name || null,
              uri: a.gid ? `spotify:artist:${Spicetify.URI.hexToId?.(a.gid) || ''}` : null,
            })),
            durationMs: meta.duration ?? null,
          };
        }
      }
    } catch {
      // fall through
    }
    try {
      const t = await Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/tracks/${trackId}`);
      if (t?.name) {
        return {
          uri: t.uri || trackUri,
          name: t.name,
          artists: (t.artists || []).map((a) => ({ name: a.name, uri: a.uri })),
          durationMs: t.duration_ms ?? null,
        };
      }
    } catch {
      // ignore
    }
    return null;
  }

  async function fetchTrackMetadataExtensions(metaExt, trackUri, extIds) {
    const out = {};
    if (!metaExt?.fetch) return out;
    try {
      const res = await metaExt.fetch(...extIds.map((id) => [trackUri, id]));
      for (const id of extIds) {
        if (res?.[trackUri]?.[id] !== undefined) out[id] = res[trackUri][id];
      }
      return out;
    } catch {
      await Promise.allSettled(
        extIds.map(async (id) => {
          const res = await metaExt.fetch([trackUri, id]);
          if (res?.[trackUri]?.[id] !== undefined) out[id] = res[trackUri][id];
        })
      );
      return out;
    }
  }

  function extractDownbeatsMs(beatsExt) {
    const beats = beatsExt?.beats || [];
    const out = [];
    for (const b of beats) {
      if (b.value === 1 || (b.downbeatConfidence ?? 0) >= 0.5) {
        out.push(Math.round((b.time ?? 0) * 1000));
      }
    }
    return out;
  }

  function measureLocalBarsDurationMs(downbeatsMs, startMs, bars) {
    if (!Array.isArray(downbeatsMs) || downbeatsMs.length < 2 || !Number.isFinite(bars) || bars <= 0) {
      return null;
    }
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < downbeatsMs.length; i++) {
      const d = Math.abs(downbeatsMs[i] - startMs);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx + bars < downbeatsMs.length) {
      const dur = downbeatsMs[bestIdx + bars] - downbeatsMs[bestIdx];
      if (dur >= 500) return dur;
    }
    // Extrapolate from nearest local 4-bar span if near end of track
    const refStart = Math.max(0, Math.min(bestIdx, downbeatsMs.length - 5));
    const refSpan = Math.min(4, downbeatsMs.length - 1 - refStart);
    if (refSpan > 0) {
      const barDur = (downbeatsMs[refStart + refSpan] - downbeatsMs[refStart]) / refSpan;
      if (barDur >= 300) return Math.round(barDur * bars);
    }
    return null;
  }

  const FIXED_LOOP_BEATS = { 8: 1, 1: 2, 2: 4, 3: 8, 4: 16 };

  function isFlatCurveAt(curveObj, targetVal, tol = 0.005) {
    if (!curveObj?.curves?.length) return true;
    for (const seg of curveObj.curves) {
      for (const pt of seg.points || []) {
        if (Math.abs((pt.y ?? targetVal) - targetVal) > tol) return false;
      }
    }
    return true;
  }

  function isNeutralFilterGroup(group) {
    if (!group || typeof group !== 'object') return true;
    return (
      isFlatCurveAt(group.cutoff, 0.5) &&
      isFlatCurveAt(group.resonance, 0.5) &&
      isFlatCurveAt(group.noiseColor, 0.5)
    );
  }

  function collectTransitionWarnings(recipe) {
    const warnings = [];
    const ov = recipe?.overlap;
    if (!ov) return warnings;
    if (ov.startBMs < 500 && (ov.isBeatmatched || Math.abs((ov.speedB ?? 1) - 1) > 0.001)) {
      warnings.push(
        `startBMs (${ov.startBMs}ms) is below Spotify's 500ms pre-roll safety margin; shift startAMs and startBMs forward by >=1 bar to avoid intermittent Track A drop on Spotify Desktop.`
      );
    }
    return warnings;
  }

  async function buildNativeTransitionRecipe(mixApi, params) {
    const {
      trackAUri,
      trackBUri,
      trackARowId,
      trackBRowId,
      mode = 'auto',
      startAMs,
      startBMs,
      durationMs,
      durationBars,
      beatmatch,
      presetId,
      volumeStyleId,
      eqStyleId,
      filterFxStyleId,
      fxStyleId,
      loopingStyleId,
      jogwheelStyleId,
      curveOverrides,
    } = params;

    const metaExt = getMetadataExtensionsApi(mixApi);

    const [candidates, beatsAExt, beatsBExt] = await Promise.all([
      (async () => {
        try {
          return await mixApi.getAutoTransitionCandidatesForTrackPair(trackAUri, trackBUri);
        } catch {
          const autoTransition = await mixApi.getAutoTransitionForTrackPair(trackAUri, trackBUri);
          return { autoTransition, beatmatchedCandidate: null };
        }
      })(),
      fetchTrackMetadataExtensions(metaExt, trackAUri, [217]).catch(() => ({})),
      fetchTrackMetadataExtensions(metaExt, trackBUri, [217]).catch(() => ({})),
    ]);

    const base =
      mode === 'long'
        ? candidates?.beatmatchedCandidate || candidates?.autoTransition
        : candidates?.autoTransition || candidates?.beatmatchedCandidate;

    if (!base?.overlap) {
      throw new Error(`Spotify could not compute a transition baseline for ${trackAUri} -> ${trackBUri}`);
    }

    let maxLen = 35000;
    try {
      const m = await mixApi.getMaxTransitionLength();
      if (Number.isFinite(m) && m > 0) maxLen = m;
    } catch {
      // default 35000ms
    }

    const downbeatsA = extractDownbeatsMs(beatsAExt[217]);
    const downbeatsB = extractDownbeatsMs(beatsBExt[217]);

    const overlap = { ...base.overlap };
    if (trackARowId) overlap.trackARowId = trackARowId;
    if (trackBRowId) overlap.trackBRowId = trackBRowId;

    const customStartA = Number.isFinite(startAMs);
    const customStartB = Number.isFinite(startBMs);
    if (customStartA) overlap.startAMs = Math.max(0, Math.round(startAMs));
    if (customStartB) overlap.startBMs = Math.max(0, Math.round(startBMs));

    const baseBarMs =
      base.overlap.durationBars > 0 && base.overlap.durationMs > 0
        ? base.overlap.durationMs / base.overlap.durationBars
        : overlap.bpmA > 0
          ? 4 * (60000 / overlap.bpmA)
          : 2000;

    let targetBars = overlap.durationBars;
    if (Number.isFinite(durationBars) && durationBars > 0) {
      targetBars = durationBars;
      overlap.durationBars = durationBars;
      if (!Number.isFinite(durationMs)) {
        // Measure EXACT local downbeat-grid duration around startAMs (fixes variable-tempo tracks!)
        const localDurA = measureLocalBarsDurationMs(downbeatsA, overlap.startAMs, durationBars);
        const computedMs = localDurA ?? Math.round(baseBarMs * durationBars);
        overlap.durationMs = Math.min(maxLen, Math.max(500, computedMs));
      }
    }
    if (Number.isFinite(durationMs) && durationMs > 0) {
      overlap.durationMs = Math.min(maxLen, Math.max(500, Math.round(durationMs)));
      if (!Number.isFinite(durationBars) && baseBarMs > 0) {
        targetBars = Math.max(1, Math.round(overlap.durationMs / baseBarMs));
        overlap.durationBars = targetBars;
      }
    }

    // Recompute exact local beatmatched speedB from real local bar durations when beatmatched
    let beatmatchPreference = base.beatmatchPreference ?? 0;
    if (beatmatch === false) {
      overlap.isBeatmatched = false;
      overlap.speedA = 1;
      overlap.speedB = 1;
      beatmatchPreference = 1; // BEATMATCH_PREFERENCE_OFF
    } else if (beatmatch === true || (beatmatch === undefined && overlap.isBeatmatched)) {
      overlap.isBeatmatched = true;
      overlap.speedA = 1;
      const localDurA = measureLocalBarsDurationMs(downbeatsA, overlap.startAMs, targetBars);
      const localDurB = measureLocalBarsDurationMs(downbeatsB, overlap.startBMs, targetBars);
      if (localDurA && localDurB && (customStartA || customStartB || Number.isFinite(durationBars) || !overlap.speedB || overlap.speedB === 1)) {
        const direct = localDurB / localDurA;
        const half = (localDurB * 0.5) / localDurA;
        const dbl = (localDurB * 2) / localDurA;
        const bestRatio = [direct, half, dbl].sort((a, b) => Math.abs(1 - a) - Math.abs(1 - b))[0];
        if (bestRatio >= 0.85 && bestRatio <= 1.15) {
          overlap.speedB = bestRatio;
        }
      } else if (overlap.bpmA > 0 && overlap.bpmB > 0 && (!overlap.speedB || overlap.speedB === 1)) {
        const direct = overlap.bpmA / overlap.bpmB;
        const half = overlap.bpmA / (overlap.bpmB * 2);
        const dbl = overlap.bpmA / (overlap.bpmB / 2);
        const bestRatio = [direct, half, dbl].sort((a, b) => Math.abs(1 - a) - Math.abs(1 - b))[0];
        if (bestRatio >= 0.85 && bestRatio <= 1.15) {
          overlap.speedB = bestRatio;
        }
      }
      if (beatmatch === true) beatmatchPreference = 2; // BEATMATCH_PREFERENCE_ON
    }

    // Match Spotify Mix Editor (fc.aH): sync overlap bpmA/bpmB with durationBars/durationMs & normalize itemSpeed
    if (overlap.isBeatmatched && overlap.durationBars > 0 && overlap.durationMs > 0) {
      const effectiveBpm = (4 * overlap.durationBars * 60000) / overlap.durationMs;
      if (Number.isFinite(effectiveBpm) && effectiveBpm > 0) {
        overlap.bpmA = effectiveBpm;
        overlap.bpmB = effectiveBpm;
      }
    }
    overlap.itemSpeedA = Number.isFinite(overlap.itemSpeedA) && overlap.itemSpeedA > 0 ? overlap.itemSpeedA : 1;
    overlap.itemSpeedB = Number.isFinite(overlap.itemSpeedB) && overlap.itemSpeedB > 0 ? overlap.itemSpeedB : 1;

    const basePreset = base.preset || { id: 1, type: 3 };
    const preset = {
      ...basePreset,
      id: Number.isInteger(presetId) ? presetId : basePreset.id,
      type: basePreset.type ?? 3,
    };
    if (Number.isInteger(volumeStyleId)) preset.volumeStyleOverride = { id: volumeStyleId };
    if (Number.isInteger(eqStyleId)) preset.eqStyleOverride = { id: eqStyleId };
    if (Number.isInteger(filterFxStyleId)) preset.filterFxStyleOverride = { id: filterFxStyleId };
    if (Number.isInteger(fxStyleId)) preset.fxStyleOverride = { id: fxStyleId };
    if (Number.isInteger(jogwheelStyleId)) preset.jogwheelStyleOverride = { id: jogwheelStyleId };
    if (Number.isInteger(loopingStyleId) && loopingStyleId > 0) {
      preset.loopingStyleOverride = { id: loopingStyleId };
      // Fetch real Spotify looping blocks (required for HalvingEnd & custom beat loops!)
      try {
        const loopRes = await mixApi.getLoopingBlocksForLoopingStyleIds([loopingStyleId]);
        const entry = loopRes?.loopingStyleBlocks?.find((b) => b?.style?.id === loopingStyleId);
        const blocks = entry?.out?.blocks;
        if (Array.isArray(blocks) && blocks.length > 0) {
          preset.loopingOutBlocksOverride = { blocks };
        } else if (FIXED_LOOP_BEATS[loopingStyleId]) {
          preset.loopingOutBlocksOverride = {
            blocks: [{ type: 1, beats: FIXED_LOOP_BEATS[loopingStyleId], start: 0, end: 1 }],
          };
        }
      } catch {
        if (FIXED_LOOP_BEATS[loopingStyleId]) {
          preset.loopingOutBlocksOverride = {
            blocks: [{ type: 1, beats: FIXED_LOOP_BEATS[loopingStyleId], start: 0, end: 1 }],
          };
        }
      }
    }

    // Apply point-by-point custom automation curve overrides (Volume, 3-band EQ, Filter, FX)
    if (curveOverrides && typeof curveOverrides === 'object') {
      if (curveOverrides.volumeOutCurveOverride) preset.volumeOutCurveOverride = curveOverrides.volumeOutCurveOverride;
      if (curveOverrides.volumeInCurveOverride) preset.volumeInCurveOverride = curveOverrides.volumeInCurveOverride;
      if (curveOverrides.eqOutCurveOverrides) preset.eqOutCurveOverrides = curveOverrides.eqOutCurveOverrides;
      if (curveOverrides.eqInCurveOverrides) preset.eqInCurveOverrides = curveOverrides.eqInCurveOverrides;

      // Avoid attaching dummy flat-0.5 filter curve overrides; use clean filterFxStyleOverride: { id: 0 } instead
      const hasFltOverrides = Boolean(curveOverrides.filterOutCurveOverrides || curveOverrides.filterInCurveOverrides);
      if (hasFltOverrides) {
        const neutralOut = isNeutralFilterGroup(curveOverrides.filterOutCurveOverrides);
        const neutralIn = isNeutralFilterGroup(curveOverrides.filterInCurveOverrides);
        if (neutralOut && neutralIn) {
          if (!preset.filterFxStyleOverride) preset.filterFxStyleOverride = { id: 0 };
        } else {
          if (curveOverrides.filterOutCurveOverrides) preset.filterOutCurveOverrides = curveOverrides.filterOutCurveOverrides;
          if (curveOverrides.filterInCurveOverrides) preset.filterInCurveOverrides = curveOverrides.filterInCurveOverrides;
        }
      }

      if (curveOverrides.fxOutCurveOverrides) preset.fxOutCurveOverrides = curveOverrides.fxOutCurveOverrides;
      if (curveOverrides.fxInCurveOverrides) preset.fxInCurveOverrides = curveOverrides.fxInCurveOverrides;
      // Ensure Spotify mounts a matching tail FX processor when fx curve overrides are present
      if ((preset.fxOutCurveOverrides || preset.fxInCurveOverrides) && !preset.fxStyleOverride) {
        const fxGroup = preset.fxOutCurveOverrides || preset.fxInCurveOverrides;
        if (fxGroup.echoDryWet) preset.fxStyleOverride = { id: 5 }; // EchoHalfOutEnd
        else if (fxGroup.reverbDryWet) preset.fxStyleOverride = { id: 3 }; // ReverbOutEnd
        else if (fxGroup.delayDryWet) preset.fxStyleOverride = { id: 9 }; // Delay3QCutEnd
      }
    }

    return {
      ...base,
      overlap,
      preset,
      isOverlapOverride: true,
      isPresetIdOverride: true,
      beatmatchPreference,
    };
  }

  async function resolvePlaylistTransitionPair(playlistUri, { itemUid, trackAUri, trackBUri }) {
    const page = await Spicetify.Platform.PlaylistAPI.getContents(playlistUri, { offset: 0, limit: 500 });
    const items = page?.items || [];
    let idx = -1;

    if (itemUid) {
      idx = items.findIndex((it) => (it?.uid || it?.rowId) === itemUid);
    }
    if (idx === -1 && trackAUri && trackBUri) {
      idx = items.findIndex((it, i) => it?.uri === trackAUri && items[i + 1]?.uri === trackBUri);
    }
    if (idx === -1 && trackAUri) {
      idx = items.findIndex((it) => it?.uri === trackAUri);
    }

    if (idx === -1) {
      throw new Error(`Could not find track in playlist ${playlistUri}`);
    }
    const itemA = items[idx];
    const itemB = items[idx + 1];
    if (!itemB?.uri) {
      throw new Error('Track A is the last item in the playlist; there is no next track to transition into.');
    }
    return {
      index: idx,
      trackAUri: itemA.uri,
      trackAUid: itemA.uid || itemA.rowId,
      trackAName: itemA.name || null,
      trackBUri: itemB.uri,
      trackBUid: itemB.uid || itemB.rowId,
      trackBName: itemB.name || null,
    };
  }

  function easeCurve(t, curve) {
    const x = Math.max(0, Math.min(1, t));
    if (curve === 'linear') return x;
    if (curve === 'exp') return x * x;
    // Smooth cosine S-curve (DJ crossfader feel)
    return 0.5 - 0.5 * Math.cos(Math.PI * x);
  }

  async function runAudioRamp({ durationMs, curve, isCancelled, onStep }) {
    const stepMs = 35;
    const steps = Math.max(1, Math.round(durationMs / stepMs));
    for (let i = 1; i <= steps; i++) {
      if (isCancelled()) return;
      const eased = easeCurve(i / steps, curve);
      try {
        onStep(eased);
      } catch {
        // ignore transient player/EQ error during ramp
      }
      if (i < steps) await sleep(stepMs);
    }
  }

  async function captureEqSnapshot(eqApi) {
    const active = eqApi.getActivePreset?.();
    const gains = {};
    for (const f of active?.filters || []) {
      gains[f.key] = f.gain ?? 0;
    }
    let enabled = false;
    try {
      const val = await eqApi.enabledValue?.getValue?.();
      enabled = Boolean(val ?? eqApi.enabledValue?.value);
    } catch {
      enabled = Boolean(eqApi.enabledValue?.value);
    }
    return { enabled, presetKey: active?.key || 'flat', gains };
  }

  function applyEqSweepStep(eqApi, snapshot, sweep, progress) {
    const p = Math.max(0, Math.min(1, progress));
    if (sweep === 'bass_cut') {
      for (const key of [EQ_BAND_KEYS.hz60, EQ_BAND_KEYS.hz150]) {
        const base = snapshot.gains[key] ?? 0;
        eqApi.setFilterGain(key, Number((base + (-12 - base) * p).toFixed(1)));
      }
    } else if (sweep === 'low_pass') {
      for (const key of [EQ_BAND_KEYS.hz15000, EQ_BAND_KEYS.hz2400]) {
        const base = snapshot.gains[key] ?? 0;
        eqApi.setFilterGain(key, Number((base + (-12 - base) * p).toFixed(1)));
      }
    } else if (sweep === 'high_pass') {
      for (const key of [EQ_BAND_KEYS.hz60, EQ_BAND_KEYS.hz150, EQ_BAND_KEYS.hz400]) {
        const base = snapshot.gains[key] ?? 0;
        eqApi.setFilterGain(key, Number((base + (-12 - base) * p).toFixed(1)));
      }
    }
  }

  function restoreEqSnapshot(eqApi, snapshot) {
    try {
      for (const [key, gain] of Object.entries(snapshot.gains || {})) {
        eqApi.setFilterGain(key, gain);
      }
      if (!snapshot.enabled) {
        eqApi.setEnabledState?.(false);
      }
    } catch {
      // ignore
    }
  }

  function buildEqBandTargets(eqBands) {
    const out = {};
    for (const [alias, key] of Object.entries(EQ_BAND_KEYS)) {
      if (typeof eqBands[alias] === 'number' && Number.isFinite(eqBands[alias])) {
        out[key] = Math.max(-12, Math.min(12, Number(eqBands[alias].toFixed(1))));
      }
    }
    return out;
  }

  // =========================================================
  // WebSocket Bridge Client with Auto-Reconnect + State Bus
  // =========================================================

  let ws = null;
  let reconnectDelay = 1000;
  let reconnectTimer = null;
  let menuItem = null;
  let connectionState = 'connecting'; // 'connected' | 'connecting' | 'disconnected'
  const stateListeners = new Set();

  function setConnectionState(nextState) {
    connectionState = nextState;
    updateMenuStatus(nextState);
    for (const listener of stateListeners) {
      try {
        listener(nextState, getBridgeConfig());
      } catch {
        // ignore UI listener errors
      }
    }
  }

  function updateMenuStatus(state) {
    if (!menuItem) return;
    const labels = {
      connected: 'Spicetify MCP · Connected',
      connecting: 'Spicetify MCP · Connecting…',
      disconnected: 'Spicetify MCP · Offline',
    };
    const label = labels[state] || 'Spicetify MCP';
    try {
      // Spicetify.Menu.Item extends ContextMenuV2.Item whose reactive label property is `children`
      if ('children' in menuItem) {
        menuItem.children = label;
      } else if (typeof menuItem.setName === 'function') {
        menuItem.setName(label);
      }
      menuItem.setState?.(state === 'connected');
    } catch {
      // Ignore Menu API incompatibilities across Spotify versions
    }
  }

  function clearReconnectTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, reconnectDelay);
    reconnectDelay = Math.min(Math.round(reconnectDelay * 1.5), 3000);
  }

  function reconnectNow() {
    clearReconnectTimer();
    reconnectDelay = 1000;
    if (ws) {
      const prev = ws;
      ws = null;
      prev.onopen = null;
      prev.onmessage = null;
      prev.onclose = null;
      prev.onerror = null;
      try {
        prev.close();
      } catch {
        // ignore
      }
    }
    connect();
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const { host, port, token } = getBridgeConfig();
    const url = token
      ? `ws://${host}:${port}/?token=${encodeURIComponent(token)}`
      : `ws://${host}:${port}/`;
    setConnectionState('connecting');

    let socket;
    try {
      socket = new WebSocket(url);
      ws = socket;
    } catch (err) {
      console.warn('[spicetify-mcp] WebSocket creation failed:', err);
      ws = null;
      setConnectionState('disconnected');
      scheduleReconnect();
      return;
    }

    socket.onopen = async () => {
      if (ws !== socket) return;
      reconnectDelay = 1000;
      setConnectionState('connected');
      console.log(`[spicetify-mcp] Connected to ws://${host}:${port}`);

      let user = null;
      try {
        const profile = await Spicetify.Platform?.UserAPI?.getUser?.();
        if (profile) {
          user = { displayName: profile.displayName || null, username: profile.username || null };
        }
      } catch {
        // optional
      }

      if (ws === socket && socket.readyState === WebSocket.OPEN) {
        socket.send(
          safeStringify({
            type: 'hello',
            meta: {
              spicetifyVersion: Spicetify.Config?.version || null,
              user,
              availableHandlers: Object.keys(handlers),
            },
          })
        );
      }
    };

    socket.onmessage = async (event) => {
      if (ws !== socket) return;
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'welcome' && msg.graphqlHashes) {
        serverGraphqlHashes = msg.graphqlHashes;
        return;
      }

      if (msg.type === 'request' && msg.id != null) {
        const fn = handlers[msg.method];
        if (!fn) {
          socket.send(
            safeStringify({
              type: 'response',
              id: msg.id,
              error: `Unknown method: ${msg.method}`,
            })
          );
          return;
        }

        try {
          const reqParams = msg.params || {};
          if (reqParams._graphqlHashes && typeof reqParams._graphqlHashes === 'object') {
            serverGraphqlHashes = { ...serverGraphqlHashes, ...reqParams._graphqlHashes };
          }
          const result = await fn(reqParams);
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(safeStringify({ type: 'response', id: msg.id, result }));
          }
        } catch (err) {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(
              safeStringify({
                type: 'response',
                id: msg.id,
                error: err instanceof Error ? err.message : String(err),
              })
            );
          }
        }
      }
    };

    socket.onclose = () => {
      if (ws !== socket) return;
      ws = null;
      setConnectionState('disconnected');
      scheduleReconnect();
    };

    socket.onerror = () => {
      // onclose will transition state and schedule reconnect
    };
  }

  // =========================================================
  // Lightweight Settings Modal UI
  // =========================================================

  const STYLE_ID = 'spicetify-mcp-modal-styles';

  function ensureModalStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .smcp-root {
        display: flex;
        flex-direction: column;
        gap: 16px;
        color: var(--spice-text, #ffffff);
        font-family: var(--font-family, inherit);
        padding: 4px 2px 6px;
        min-width: 340px;
      }
      .smcp-status-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 12px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid rgba(255, 255, 255, 0.09);
      }
      .smcp-status-left {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .smcp-dot {
        width: 9px;
        height: 9px;
        border-radius: 999px;
        flex-shrink: 0;
        transition: background-color 180ms ease, box-shadow 180ms ease;
      }
      .smcp-dot[data-state="connected"] {
        background: #1ed760;
        box-shadow: 0 0 0 3px rgba(30, 215, 96, 0.22);
      }
      .smcp-dot[data-state="connecting"] {
        background: #f59e0b;
        box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.22);
        animation: smcp-pulse 1.4s ease-in-out infinite;
      }
      .smcp-dot[data-state="disconnected"] {
        background: rgba(255, 255, 255, 0.42);
        box-shadow: none;
      }
      @keyframes smcp-pulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.45; }
      }
      @media (prefers-reduced-motion: reduce) {
        .smcp-dot[data-state="connecting"] { animation: none; }
        .smcp-btn, .smcp-input, .smcp-copy-btn { transition: none !important; }
      }
      .smcp-status-text {
        font-size: 13px;
        font-weight: 600;
        line-height: 1.3;
      }
      .smcp-grid {
        display: grid;
        grid-template-columns: 1.15fr 0.85fr;
        gap: 12px;
      }
      .smcp-field {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .smcp-label {
        font-size: 12px;
        font-weight: 600;
        color: var(--spice-subtext, rgba(255, 255, 255, 0.7));
        letter-spacing: 0.01em;
      }
      .smcp-input {
        width: 100%;
        box-sizing: border-box;
        height: 38px;
        padding: 0 12px;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(0, 0, 0, 0.28);
        color: var(--spice-text, #ffffff);
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 13px;
        outline: none;
        transition: border-color 150ms ease, background-color 150ms ease;
      }
      .smcp-input:focus-visible {
        border-color: var(--spice-button, #1ed760);
        background: rgba(0, 0, 0, 0.4);
      }
      .smcp-input[readonly] {
        color: var(--spice-subtext, rgba(255, 255, 255, 0.72));
        background: rgba(255, 255, 255, 0.04);
        cursor: default;
      }
      .smcp-input[aria-invalid="true"] {
        border-color: #f87171;
      }
      .smcp-endpoint-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 12px;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .smcp-endpoint-code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12.5px;
        color: var(--spice-subtext, rgba(255, 255, 255, 0.8));
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .smcp-error {
        font-size: 12px;
        color: #fca5a5;
        min-height: 16px;
        margin-top: -8px;
      }
      .smcp-hint {
        font-size: 11.5px;
        line-height: 1.45;
        color: var(--spice-subtext, rgba(255, 255, 255, 0.65));
        margin-top: -6px;
      }
      .smcp-hint code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        padding: 1px 5px;
        border-radius: 4px;
        background: rgba(255, 255, 255, 0.08);
        color: var(--spice-text, #ffffff);
      }
      .smcp-actions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-top: 2px;
      }
      .smcp-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 36px;
        padding: 0 16px;
        border-radius: 999px;
        border: 1px solid transparent;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        transition: transform 120ms ease, opacity 150ms ease, background-color 150ms ease, border-color 150ms ease;
      }
      .smcp-btn:active:not(:disabled) {
        transform: scale(0.97);
      }
      .smcp-btn:focus-visible {
        outline: 2px solid var(--spice-button, #1ed760);
        outline-offset: 2px;
      }
      .smcp-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .smcp-btn-primary {
        background: var(--spice-button, #1ed760);
        color: #000000;
      }
      .smcp-btn-primary:hover:not(:disabled) {
        filter: brightness(1.06);
      }
      .smcp-btn-ghost {
        background: transparent;
        color: var(--spice-subtext, rgba(255, 255, 255, 0.78));
        border-color: rgba(255, 255, 255, 0.14);
        height: 32px;
        padding: 0 12px;
        font-size: 12px;
        font-weight: 600;
      }
      .smcp-btn-ghost:hover:not(:disabled) {
        color: var(--spice-text, #ffffff);
        border-color: rgba(255, 255, 255, 0.3);
        background: rgba(255, 255, 255, 0.06);
      }
      .smcp-btn-text {
        background: transparent;
        color: var(--spice-subtext, rgba(255, 255, 255, 0.7));
        padding: 0 8px;
        font-weight: 600;
      }
      .smcp-btn-text:hover:not(:disabled) {
        color: var(--spice-text, #ffffff);
      }
    `;
    document.head.appendChild(style);
  }

  async function copyText(text) {
    try {
      if (Spicetify.Platform?.ClipboardAPI?.copy) {
        await Spicetify.Platform.ClipboardAPI.copy(text);
        return true;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  function openSettingsModal() {
    if (!Spicetify.PopupModal?.display) {
      reconnectNow();
      Spicetify.showNotification?.('Spicetify MCP: Reconnecting…');
      return;
    }

    ensureModalStyles();

    const cfg = getBridgeConfig();
    const root = document.createElement('div');
    root.className = 'smcp-root';

    root.innerHTML = `
      <div class="smcp-status-bar">
        <div class="smcp-status-left">
          <span class="smcp-dot" data-role="dot" data-state="${connectionState}"></span>
          <span class="smcp-status-text" data-role="status" aria-live="polite"></span>
        </div>
        <button type="button" class="smcp-btn smcp-btn-ghost" data-role="reconnect">Reconnect</button>
      </div>

      <div class="smcp-grid">
        <div class="smcp-field">
          <label class="smcp-label" for="smcp-host-input">Connect IP</label>
          <input id="smcp-host-input" class="smcp-input" type="text" value="${cfg.host}" readonly />
        </div>
        <div class="smcp-field">
          <label class="smcp-label" for="smcp-port-input">Port</label>
          <input id="smcp-port-input" class="smcp-input" type="number" min="1024" max="65535" step="1" value="${cfg.port}" />
        </div>
      </div>

      <div class="smcp-error" data-role="error" aria-live="polite"></div>

      <div class="smcp-endpoint-row">
        <span class="smcp-endpoint-code" data-role="endpoint">ws://${cfg.host}:${cfg.port}</span>
        <button type="button" class="smcp-btn smcp-btn-ghost" data-role="copy">Copy</button>
      </div>

      <div class="smcp-hint" data-role="hint" style="display: none;"></div>

      <div class="smcp-actions">
        <button type="button" class="smcp-btn smcp-btn-text" data-role="reset">Reset (${DEFAULT_PORT})</button>
        <button type="button" class="smcp-btn smcp-btn-primary" data-role="save">Save &amp; Reconnect</button>
      </div>
    `;

    const dotEl = root.querySelector('[data-role="dot"]');
    const statusEl = root.querySelector('[data-role="status"]');
    const portInput = root.querySelector('#smcp-port-input');
    const errorEl = root.querySelector('[data-role="error"]');
    const endpointEl = root.querySelector('[data-role="endpoint"]');
    const hintEl = root.querySelector('[data-role="hint"]');
    const copyBtn = root.querySelector('[data-role="copy"]');
    const reconnectBtn = root.querySelector('[data-role="reconnect"]');
    const resetBtn = root.querySelector('[data-role="reset"]');
    const saveBtn = root.querySelector('[data-role="save"]');

    const statusCopy = {
      connected: 'Connected to MCP Bridge',
      connecting: 'Connecting to MCP Bridge…',
      disconnected: 'Offline — waiting for MCP Server',
    };

    function parsePortInput() {
      const raw = portInput.value.trim();
      if (!/^\d+$/.test(raw)) return null;
      const num = Number(raw);
      return isValidPort(num) ? num : null;
    }

    function syncForm() {
      const current = getBridgeConfig();
      const parsed = parsePortInput();
      const valid = parsed !== null;
      const dirty = valid && parsed !== current.port;

      portInput.setAttribute('aria-invalid', valid ? 'false' : 'true');
      errorEl.textContent = valid ? '' : 'Enter a port between 1024 and 65535.';
      saveBtn.disabled = !dirty;
      resetBtn.style.visibility = current.port !== DEFAULT_PORT || (valid && parsed !== DEFAULT_PORT) ? 'visible' : 'hidden';

      const displayPort = valid ? parsed : current.port;
      endpointEl.textContent = `ws://${current.host}:${displayPort}`;

      if (displayPort !== DEFAULT_PORT) {
        hintEl.style.display = 'block';
        hintEl.innerHTML = `Sync server port with <code>SPICETIFY_MCP_PORT=${displayPort}</code> or <code>node cli.mjs set-port ${displayPort}</code>.`;
      } else {
        hintEl.style.display = 'none';
      }
    }

    function onStateChange(state) {
      if (!root.isConnected) {
        stateListeners.delete(onStateChange);
        return;
      }
      dotEl.dataset.state = state;
      statusEl.textContent = statusCopy[state] || state;
    }

    stateListeners.add(onStateChange);
    dotEl.dataset.state = connectionState;
    statusEl.textContent = statusCopy[connectionState] || connectionState;
    syncForm();

    portInput.addEventListener('input', syncForm);
    portInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !saveBtn.disabled) {
        saveBtn.click();
      }
    });

    reconnectBtn.addEventListener('click', () => {
      reconnectNow();
    });

    copyBtn.addEventListener('click', async () => {
      const ok = await copyText(endpointEl.textContent);
      copyBtn.textContent = ok ? 'Copied' : 'Failed';
      setTimeout(() => {
        if (root.isConnected) copyBtn.textContent = 'Copy';
      }, 1400);
    });

    resetBtn.addEventListener('click', () => {
      portInput.value = String(DEFAULT_PORT);
      setCustomPort(DEFAULT_PORT);
      syncForm();
      reconnectNow();
      Spicetify.showNotification?.(`Spicetify MCP: Port reset to ${DEFAULT_PORT}`);
    });

    saveBtn.addEventListener('click', () => {
      const parsed = parsePortInput();
      if (parsed === null) return;
      setCustomPort(parsed);
      syncForm();
      reconnectNow();
      Spicetify.showNotification?.(`Spicetify MCP: Connecting to ${DEFAULT_HOST}:${parsed}`);
    });

    Spicetify.PopupModal.display({
      title: 'Spicetify MCP',
      content: root,
    });
  }

  // Register Profile Menu item with custom SVG icon
  try {
    if (Spicetify.Menu?.Item) {
      menuItem = new Spicetify.Menu.Item(
        'Spicetify MCP · Connecting…',
        false,
        () => openSettingsModal(),
        MCP_ICON_SVG
      );
      menuItem.register();
    }
  } catch {
    // non-fatal if Menu API changes
  }

  connect();
})();
