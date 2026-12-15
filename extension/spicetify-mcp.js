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
  };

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
          const result = await fn(msg.params || {});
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
