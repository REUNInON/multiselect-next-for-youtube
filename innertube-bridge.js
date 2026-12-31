(() => {
  'use strict';

  if (window.__YT_MULTISELECT_BRIDGE_LOADED__) return;
  window.__YT_MULTISELECT_BRIDGE_LOADED__ = true;

  const CHANNEL = 'YT_MULTISELECT_BRIDGE';

  function getCookie(name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = document.cookie.match(new RegExp('(?:^|;\\s*)' + escaped + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : null;
  }

  async function sha1Hex(str) {
    const data = new TextEncoder().encode(str);
    const hashBuf = await crypto.subtle.digest('SHA-1', data);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  async function buildAuthHeader() {
    const sapisid =
      getCookie('SAPISID') ||
      getCookie('__Secure-3PAPISID') ||
      getCookie('__Secure-1PAPISID');
    if (!sapisid) {
      throw new Error('YouTube session not found. Please sign in to your YouTube account.');
    }
    const ts = Math.floor(Date.now() / 1000);
    const origin = location.origin;
    const hash = await sha1Hex(`${ts} ${sapisid} ${origin}`);
    const parts = [`SAPISIDHASH ${ts}_${hash}`];

    const p1 = getCookie('__Secure-1PAPISID');
    if (p1) {
      const h1 = await sha1Hex(`${ts} ${p1} ${origin}`);
      parts.push(`SAPISID1PHASH ${ts}_${h1}`);
    }
    const p3 = getCookie('__Secure-3PAPISID');
    if (p3) {
      const h3 = await sha1Hex(`${ts} ${p3} ${origin}`);
      parts.push(`SAPISID3PHASH ${ts}_${h3}`);
    }
    return parts.join(' ');
  }

  function getYtCfg() {
    const cfg = window.ytcfg;
    if (!cfg) throw new Error('YouTube configuration (ytcfg) is not ready yet.');
    const get = (k) => (typeof cfg.get === 'function' ? cfg.get(k) : cfg.data_?.[k]);
    const apiKey = get('INNERTUBE_API_KEY');
    const context = get('INNERTUBE_CONTEXT');
    if (!apiKey || !context) {
      throw new Error('YouTube InnerTube API context is unavailable. Please reload the page.');
    }
    return {
      apiKey,
      context,
      sessionIndex: get('SESSION_INDEX') ?? '0',
      delegatedSessionId: get('DELEGATED_SESSION_ID') || null,
      visitorData: get('VISITOR_DATA') || context?.client?.visitorData || null,
      clientVersion:
        get('INNERTUBE_CLIENT_VERSION') ||
        context?.client?.clientVersion ||
        '2.20260101.00.00',
    };
  }

  async function innertubePost(endpoint, bodyObj) {
    const cfg = getYtCfg();
    const auth = await buildAuthHeader();
    const url = `${location.origin}/youtubei/v1/${endpoint}?key=${encodeURIComponent(cfg.apiKey)}&prettyPrint=false`;

    const headers = {
      'Content-Type': 'application/json',
      Authorization: auth,
      'X-Origin': location.origin,
      'X-Goog-AuthUser': String(cfg.sessionIndex),
      'X-YouTube-Client-Name': '1',
      'X-YouTube-Client-Version': cfg.clientVersion,
    };
    if (cfg.delegatedSessionId) {
      headers['X-Goog-PageId'] = String(cfg.delegatedSessionId);
    }
    if (cfg.visitorData) {
      headers['X-Goog-Visitor-Id'] = String(cfg.visitorData);
    }

    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        context: cfg.context,
        ...bodyObj,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`YouTube API (${res.status}): ${text.slice(0, 180)}`);
    }
    return res.json();
  }

  function findAllByKey(obj, keyName, results = [], visited = new WeakSet()) {
    if (!obj || typeof obj !== 'object') return results;
    if (visited.has(obj)) return results;
    visited.add(obj);

    if (Object.prototype.hasOwnProperty.call(obj, keyName)) {
      results.push(obj[keyName]);
    }
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        findAllByKey(obj[i], keyName, results, visited);
      }
    } else {
      const keys = Object.keys(obj);
      for (let i = 0; i < keys.length; i++) {
        findAllByKey(obj[keys[i]], keyName, results, visited);
      }
    }
    return results;
  }

  async function getPlaylists(sampleVideoId) {
    const data = await innertubePost('playlist/get_add_to_playlist', {
      videoIds: [sampleVideoId || 'dQw4w9WgXcQ'],
    });

    const options = findAllByKey(data, 'playlistAddToOptionRenderer');
    const seen = new Set();
    const playlists = [];

    for (const opt of options) {
      const id = opt?.playlistId;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const title =
        opt?.title?.simpleText ||
        opt?.title?.runs?.map((r) => r.text).join('') ||
        id;
      const privacy = opt?.privacy || 'UNKNOWN';
      playlists.push({ id, title, privacy });
    }
    return playlists;
  }

  async function addToPlaylist(playlistId, videoIds) {
    const chunkSize = 50;
    let totalAdded = 0;
    for (let i = 0; i < videoIds.length; i += chunkSize) {
      const chunk = videoIds.slice(i, i + chunkSize);
      const actions = chunk.map((videoId) => ({
        action: 'ACTION_ADD_VIDEO',
        addedVideoId: videoId,
      }));
      const res = await innertubePost('browse/edit_playlist', {
        playlistId,
        actions,
      });
      if (res?.status && res.status !== 'STATUS_SUCCEEDED') {
        throw new Error(`Playlist update failed: ${res.status}`);
      }
      totalAdded += chunk.length;
    }
    return { added: totalAdded };
  }

  async function removeFromPlaylist(playlistId, items) {
    const chunkSize = 50;
    let totalRemoved = 0;
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      const actions = chunk.map((item) => {
        if (item.setVideoId) {
          return {
            action: 'ACTION_REMOVE_VIDEO',
            setVideoId: item.setVideoId,
            removedVideoId: item.videoId,
          };
        }
        return {
          action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID',
          removedVideoId: item.videoId,
        };
      });
      const res = await innertubePost('browse/edit_playlist', {
        playlistId,
        actions,
      });
      if (res?.status && res.status !== 'STATUS_SUCCEEDED') {
        throw new Error(`Failed to remove videos: ${res.status}`);
      }
      totalRemoved += chunk.length;
    }
    return { removed: totalRemoved };
  }

  async function executeMoveActions(playlistId, actions) {
    if (!Array.isArray(actions) || !actions.length) {
      return { moved: 0 };
    }
    const chunkSize = 25;
    for (let i = 0; i < actions.length; i += chunkSize) {
      const res = await innertubePost('browse/edit_playlist', {
        playlistId,
        actions: actions.slice(i, i + chunkSize),
      });
      if (res?.status && res.status !== 'STATUS_SUCCEEDED') {
        throw new Error(`Failed to reorder playlist: ${res.status}`);
      }
    }
    return { moved: actions.length };
  }

  async function createPlaylist(title, privacyStatus, videoIds) {
    const res = await innertubePost('playlist/create', {
      title,
      privacyStatus: privacyStatus || 'PRIVATE',
      videoIds: videoIds || [],
    });
    return { playlistId: res?.playlistId || null };
  }

  function safeFindSetVideoId(obj, depth, visited) {
    if (!obj || typeof obj !== 'object' || depth > 12) return null;
    if (visited.has(obj)) return null;
    visited.add(obj);

    if (typeof obj.setVideoId === 'string' && obj.setVideoId) return obj.setVideoId;

    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        const found = safeFindSetVideoId(obj[i], depth + 1, visited);
        if (found) return found;
      }
    } else {
      const keys = Object.keys(obj);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k === 'parent' || k === '__dataHost' || k === 'ownerDocument' || k === 'host') continue;
        // Skip DOM nodes
        const val = obj[k];
        if (val && typeof val === 'object' && typeof val.nodeType === 'number') continue;
        const found = safeFindSetVideoId(val, depth + 1, visited);
        if (found) return found;
      }
    }
    return null;
  }

  function extractSetVideoIdFromElement(el) {
    const candidates = [
      el?.data,
      el?.__data?.data,
      el?.polymerController?.data,
      el?.inst?.data,
      el?.rawProps,
      el?.props,
      el?._props,
      el?.viewModel,
      el?.__dataHost?.data,
    ];
    const visited = new WeakSet();
    for (const d of candidates) {
      if (!d || typeof d !== 'object') continue;
      if (typeof d.setVideoId === 'string' && d.setVideoId) return d.setVideoId;
      const str = safeFindSetVideoId(d, 0, visited);
      if (str) return str;
    }
    return null;
  }

  /**
   * Always re-reads Polymer/Lit component data so recycled DOM elements never retain stale IDs.
   */
  function syncDomSetVideoIds() {
    const nodes = document.querySelectorAll(
      'ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, yt-lockup-view-model'
    );
    let count = 0;
    nodes.forEach((el) => {
      const svid = extractSetVideoIdFromElement(el);
      if (svid) {
        el.dataset.ytmsSetVideoId = svid;
        count++;
      } else if (el.dataset.ytmsSetVideoId) {
        delete el.dataset.ytmsSetVideoId;
      }
    });
    return { synced: count };
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.direction !== 'to-main') return;

    const { id, action, payload } = msg;
    try {
      let result;
      switch (action) {
        case 'GET_PLAYLISTS':
          result = await getPlaylists(payload?.sampleVideoId);
          break;
        case 'ADD_TO_PLAYLIST':
          result = await addToPlaylist(payload.playlistId, payload.videoIds);
          break;
        case 'REMOVE_FROM_PLAYLIST':
          result = await removeFromPlaylist(payload.playlistId, payload.items);
          break;
        case 'MOVE_VIDEOS_ACTIONS':
          result = await executeMoveActions(payload.playlistId, payload.actions);
          break;
        case 'CREATE_PLAYLIST':
          result = await createPlaylist(
            payload.title,
            payload.privacyStatus,
            payload.videoIds
          );
          break;
        case 'SYNC_SET_VIDEO_IDS':
          result = syncDomSetVideoIds();
          break;
        default:
          throw new Error(`Unknown bridge action: ${action}`);
      }
      window.postMessage({ channel: CHANNEL, direction: 'to-isolated', id, ok: true, result }, '*');
    } catch (err) {
      window.postMessage(
        {
          channel: CHANNEL,
          direction: 'to-isolated',
          id,
          ok: false,
          error: err?.message || String(err),
        },
        '*'
      );
    }
  });
})();
