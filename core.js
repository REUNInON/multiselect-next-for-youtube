(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.YTMS_CORE = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
  const TIMESTAMP_RE = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/;

  const TRACKED_OUTER_RENDERERS = [
    'ytd-playlist-video-renderer',
    'ytd-playlist-panel-video-renderer',
    'ytd-rich-item-renderer',
    'ytd-video-renderer',
    'ytd-grid-video-renderer',
    'ytd-compact-video-renderer',
  ].join(',');

  const AD_CONTAINERS = [
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-promoted-video-renderer',
    'ytd-display-ad-renderer',
  ].join(',');

  function collapseWhitespace(str) {
    if (!str) return '';
    return String(str).replace(/[\s\u00A0]+/g, ' ').trim();
  }

  /**
   * Normalizes text for case-insensitive substring matching across locales,
   * properly folding Turkish İ/i and I/ı while preserving other characters.
   */
  function normalizeForSearch(str) {
    const clean = collapseWhitespace(str);
    if (!clean) return '';
    return clean
      .normalize('NFKD')
      .replace(/\u0307/g, '')
      .replace(/\u0131/g, 'i')
      .toLowerCase();
  }

  function getPlaylistContext(pathname, search) {
    const params = new URLSearchParams(search || '');
    const rawList = params.get('list') || null;
    const isPlaylistPage = pathname === '/playlist' && Boolean(rawList);
    const isWatchPlaylist = pathname === '/watch' && Boolean(rawList);
    const listId = isPlaylistPage || isWatchPlaylist ? rawList : null;
    const isPlaylist = Boolean(listId);
    // Radio/Mixes (RD*), Liked Videos (LL), and Channel Uploads (UU*) do not support standard edit_playlist remove/reorder
    const isEditablePlaylist = Boolean(
      listId && !listId.startsWith('RD') && listId !== 'LL' && !listId.startsWith('UU')
    );
    return {
      playlistId: listId,
      isPlaylist,
      isPlaylistPage,
      isWatchPlaylist,
      isEditablePlaylist,
    };
  }

  function parseVideoIdFromHref(href, baseOrigin = 'https://www.youtube.com') {
    if (!href || typeof href !== 'string') return null;
    try {
      const u = new URL(href, baseOrigin);
      const host = u.hostname.toLowerCase();
      if (host === 'youtu.be') {
        const id = u.pathname.replace(/^\/+/, '').split('/')[0];
        return VIDEO_ID_RE.test(id) ? id : null;
      }
      if (!host.endsWith('youtube.com') && !host.endsWith('youtube-nocookie.com')) {
        return null;
      }
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v');
        return v && VIDEO_ID_RE.test(v) ? v : null;
      }
      const pathMatch = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([a-zA-Z0-9_-]{11})(?:[/?#]|$)/);
      if (pathMatch) return pathMatch[1];
    } catch {
      return null;
    }
    return null;
  }

  /**
   * Parses a video duration badge like "3:33", "0:00", or "1:02:03" into seconds.
   * Returns null (unknown) for non-timestamps such as "LIVE", "SHORTS", "4K", or "".
   */
  function parseDurationToSeconds(text) {
    const cleaned = collapseWhitespace(text);
    if (!cleaned) return null;
    const m = cleaned.match(TIMESTAMP_RE);
    if (!m) return null;
    const p1 = parseInt(m[1], 10);
    const p2 = parseInt(m[2], 10);
    if (m[3] !== undefined) {
      const p3 = parseInt(m[3], 10);
      return p1 * 3600 + p2 * 60 + p3;
    }
    return p1 * 60 + p2;
  }

  /**
   * Parses a user filter input for min/max duration.
   * Accepts decimal minutes ("1.5", "1,5", "10") OR timestamp strings ("1:30", "1:00:00").
   */
  function parseFilterDurationInput(raw) {
    const trimmed = collapseWhitespace(raw);
    if (!trimmed) {
      return { empty: true, valid: true, seconds: null };
    }
    if (trimmed.includes(':')) {
      const sec = parseDurationToSeconds(trimmed);
      return sec !== null
        ? { empty: false, valid: true, seconds: sec }
        : { empty: false, valid: false, seconds: null };
    }
    const normalized = trimmed.replace(',', '.');
    if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
      return { empty: false, valid: false, seconds: null };
    }
    const minutes = Number(normalized);
    if (!Number.isFinite(minutes) || minutes < 0) {
      return { empty: false, valid: false, seconds: null };
    }
    return { empty: false, valid: true, seconds: Math.round(minutes * 60) };
  }

  function compileFilter({
    titleQuery = '',
    channelQuery = '',
    minInput = '',
    maxInput = '',
    useRegex = false,
  } = {}) {
    const titleQ = collapseWhitespace(titleQuery);
    const channelQ = collapseWhitespace(channelQuery);

    let titleRe = null;
    let channelRe = null;
    if (useRegex) {
      try {
        if (titleQ) titleRe = new RegExp(titleQ, 'i');
        if (channelQ) channelRe = new RegExp(channelQ, 'i');
      } catch (err) {
        return {
          ok: false,
          errorKey: 'toastInvalidRegex',
          errorDetail: err?.message || String(err),
        };
      }
    }

    const minParsed = parseFilterDurationInput(minInput);
    if (!minParsed.valid) {
      return { ok: false, errorKey: 'toastInvalidDuration', errorDetail: String(minInput) };
    }
    const maxParsed = parseFilterDurationInput(maxInput);
    if (!maxParsed.valid) {
      return { ok: false, errorKey: 'toastInvalidDuration', errorDetail: String(maxInput) };
    }

    if (
      minParsed.seconds !== null &&
      maxParsed.seconds !== null &&
      minParsed.seconds > maxParsed.seconds
    ) {
      return { ok: false, errorKey: 'toastMinGreaterThanMax', errorDetail: '' };
    }

    return {
      ok: true,
      filter: {
        titleQ,
        titleNorm: useRegex ? '' : normalizeForSearch(titleQ),
        titleRe,
        channelQ,
        channelNorm: useRegex ? '' : normalizeForSearch(channelQ),
        channelRe,
        minSec: minParsed.seconds,
        maxSec: maxParsed.seconds,
        useRegex: Boolean(useRegex),
      },
    };
  }

  function matchRecordWithFilter(rec, filter) {
    if (!rec || !filter) return false;

    const cleanTitle = collapseWhitespace(rec.title);
    const cleanChannel = collapseWhitespace(rec.channel);

    if (filter.titleQ) {
      const hit = filter.useRegex
        ? filter.titleRe.test(cleanTitle)
        : normalizeForSearch(cleanTitle).includes(filter.titleNorm);
      if (!hit) return false;
    }

    if (filter.channelQ) {
      const hit = filter.useRegex
        ? filter.channelRe.test(cleanChannel)
        : normalizeForSearch(cleanChannel).includes(filter.channelNorm);
      if (!hit) return false;
    }

    if (filter.minSec !== null || filter.maxSec !== null) {
      if (rec.durationSec === null || rec.durationSec === undefined) {
        return false;
      }
      if (filter.minSec !== null && rec.durationSec < filter.minSec) {
        return false;
      }
      if (filter.maxSec !== null && rec.durationSec > filter.maxSec) {
        return false;
      }
    }

    return true;
  }

  function applyFilterToSelection({
    orderedKeys,
    cardRegistry,
    currentSelectedKeys,
    filter,
    mode = 'replace',
  }) {
    const nextSelected =
      mode === 'replace' || mode === 'intersect'
        ? new Set()
        : new Set(currentSelectedKeys);

    let matchedCount = 0;
    for (const k of orderedKeys) {
      const rec = cardRegistry.get(k);
      if (!rec) continue;
      if (mode === 'intersect' && !currentSelectedKeys.has(k)) continue;

      if (matchRecordWithFilter(rec, filter)) {
        matchedCount++;
        if (mode === 'remove') {
          nextSelected.delete(k);
        } else {
          nextSelected.add(k);
        }
      }
    }

    return { nextSelected, matchedCount };
  }

  function findDuplicateKeys(orderedKeys, cardRegistry, keep = 'first') {
    const seenVideoIds = new Set();
    const duplicateKeys = [];
    const keys = keep === 'last' ? [...orderedKeys].reverse() : orderedKeys;

    for (const k of keys) {
      const rec = cardRegistry.get(k);
      if (!rec || !rec.videoId) continue;
      if (seenVideoIds.has(rec.videoId)) {
        duplicateKeys.push(k);
      } else {
        seenVideoIds.add(rec.videoId);
      }
    }
    return keep === 'last' ? duplicateKeys.reverse() : duplicateKeys;
  }

  /**
   * Builds InnerTube edit_playlist reorder actions that preserve the exact
   * relative order of selected items, even if the first or last item is selected.
   */
  function buildMoveVideoActions(allItems, selectedSetVideoIds, position) {
    if (!Array.isArray(allItems) || allItems.length < 2) return [];
    const selectedSet =
      selectedSetVideoIds instanceof Set
        ? selectedSetVideoIds
        : new Set(selectedSetVideoIds || []);

    const validItems = allItems.filter((it) => it && typeof it.setVideoId === 'string' && it.setVideoId);
    const selectedInOrder = validItems.filter((it) => selectedSet.has(it.setVideoId));
    const unselectedInOrder = validItems.filter((it) => !selectedSet.has(it.setVideoId));

    if (!selectedInOrder.length || !unselectedInOrder.length) {
      return [];
    }

    // Check if already in desired target order (no-op optimization)
    const desiredOrder =
      position === 'top'
        ? [...selectedInOrder, ...unselectedInOrder]
        : [...unselectedInOrder, ...selectedInOrder];
    const alreadyOrdered = validItems.every(
      (it, idx) => it.setVideoId === desiredOrder[idx].setVideoId
    );
    if (alreadyOrdered) return [];

    const actions = [];
    if (position === 'top') {
      const anchor = unselectedInOrder[0].setVideoId;
      // Forward order before anchor keeps [s1, s2, s3] -> s1 before anchor, then s2 before anchor (after s1), etc.
      for (const it of selectedInOrder) {
        actions.push({
          action: 'ACTION_MOVE_VIDEO_BEFORE',
          setVideoId: it.setVideoId,
          movedSetVideoIdSuccessor: anchor,
        });
      }
    } else if (position === 'bottom') {
      const anchor = unselectedInOrder[unselectedInOrder.length - 1].setVideoId;
      // Reverse order after anchor keeps [s1, s2] -> s2 after anchor, then s1 after anchor (before s2) -> [..., anchor, s1, s2]
      for (let i = selectedInOrder.length - 1; i >= 0; i--) {
        actions.push({
          action: 'ACTION_MOVE_VIDEO_AFTER',
          setVideoId: selectedInOrder[i].setVideoId,
          movedSetVideoIdPredecessor: anchor,
        });
      }
    }
    return actions;
  }

  /**
   * Extracts video IDs from pasted URLs, raw 11-char IDs, exported JSON, or exported CSV,
   * without false-matching 11-character words in titles (e.g. "Programming").
   */
  function extractVideoIdsFromText(text) {
    if (!text || typeof text !== 'string') return [];
    const trimmed = text.trim();
    if (!trimmed) return [];

    const found = [];
    const seen = new Set();
    const addId = (id) => {
      if (id && VIDEO_ID_RE.test(id) && !seen.has(id)) {
        seen.add(id);
        found.push(id);
      }
    };

    // 1. JSON export format ([{ "videoId": "..." }] or ["..."])
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of arr) {
          if (typeof item === 'string') {
            addId(VIDEO_ID_RE.test(item) ? item : parseVideoIdFromHref(item));
          } else if (item && typeof item === 'object') {
            if (typeof item.videoId === 'string') addId(item.videoId);
            else if (typeof item.url === 'string') addId(parseVideoIdFromHref(item.url));
          }
        }
        if (found.length) return found;
      } catch {
        // Fall through to line-by-line parsing
      }
    }

    // 2. Line-by-line URL and ID extraction
    const urlPattern =
      /(?:https?:\/\/)?(?:[\w-]+\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\/[^\s"'<>]+/gi;

    const lines = trimmed.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      // Skip CSV header line
      if (/^"?videoId"?\s*,/i.test(line)) continue;

      const urls = line.match(urlPattern);
      if (urls && urls.length > 0) {
        for (const rawUrl of urls) {
          const cleanUrl = rawUrl.replace(/[),.;]+$/, '');
          const normalizedUrl = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;
          addId(parseVideoIdFromHref(normalizedUrl));
        }
        continue;
      }

      // No URL on this line: check if all tokens on the line are valid 11-char IDs
      const tokens = line
        .split(/[\s,;]+/)
        .map((tok) => tok.replace(/^["']|["']$/g, ''))
        .filter(Boolean);
      if (tokens.length > 0 && tokens.every((tok) => VIDEO_ID_RE.test(tok))) {
        tokens.forEach(addId);
      }
    }

    return found;
  }

  function formatCsv(records) {
    const rows = [['videoId', 'title', 'channel', 'duration', 'url']];
    for (const r of records || []) {
      rows.push([
        r.videoId || '',
        collapseWhitespace(r.title),
        collapseWhitespace(r.channel),
        collapseWhitespace(r.durationText),
        `https://www.youtube.com/watch?v=${r.videoId}`,
      ]);
    }
    const body = rows
      .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    // Prepend UTF-8 BOM for proper Unicode display in Excel
    return `\uFEFF${body}`;
  }

  /**
   * Extracts structured video info from a YouTube video card DOM element
   * across both modern Lit (yt-lockup-view-model) and classic Polymer renderers.
   */
  function extractCardInfoFromDOM(el, options = {}) {
    if (!el || typeof el.querySelector !== 'function') return null;
    const baseOrigin = options.baseOrigin || 'https://www.youtube.com';
    const checkVisibility = options.checkVisibility !== false;

    const tagName = (el.tagName || '').toLowerCase();

    // 1. Avoid double-wrapping nested yt-lockup-view-model inside outer tracked renderer
    if (tagName === 'yt-lockup-view-model') {
      const parentCard = el.parentElement?.closest?.(TRACKED_OUTER_RENDERERS);
      if (parentCard) return null;
    }

    // 2. Skip advertisements
    if (el.closest?.(AD_CONTAINERS) || el.querySelector(AD_CONTAINERS) || el.hasAttribute?.('is-ad')) {
      return null;
    }

    // 3. Skip pure Playlist/Collection folder cards (e.g. on Channel -> Playlists tab)
    if (
      tagName !== 'ytd-playlist-video-renderer' &&
      tagName !== 'ytd-playlist-panel-video-renderer'
    ) {
      if (
        el.querySelector(
          'yt-collection-thumbnail-view-model, yt-collections-stack, a[href^="/playlist?list="]'
        )
      ) {
        return null;
      }
    }

    // 4. Visibility check in live browser DOM
    if (checkVisibility && typeof getComputedStyle === 'function') {
      if (el.offsetParent === null && getComputedStyle(el).display === 'none') {
        return null;
      }
    }

    // 5. Locate video link & title element without confusing thumbnail duration overlays for titles
    const titleAnchor =
      el.querySelector('a#video-title-link[href]') ||
      el.querySelector('a#video-title[href]') ||
      el.querySelector('a.yt-lockup-metadata-view-model__title[href]') ||
      el.querySelector('a.yt-lockup-metadata-view-model-wiz__title[href]') ||
      el.querySelector('h3 a[href*="/watch"]') ||
      el.querySelector('h3 a[href*="/shorts/"]');

    const fallbackLink =
      titleAnchor ||
      el.querySelector('a#wc-endpoint[href*="/watch"]') ||
      el.querySelector('a.yt-lockup-view-model__content-image[href]') ||
      el.querySelector('a.yt-lockup-view-model-wiz__content-image[href]') ||
      el.querySelector('a#thumbnail[href]') ||
      el.querySelector('a[href*="/watch?v="]') ||
      el.querySelector('a[href*="/shorts/"]');

    if (!fallbackLink) return null;

    const videoId = parseVideoIdFromHref(fallbackLink.getAttribute('href'), baseOrigin);
    if (!videoId) return null;

    const dedicatedTitleEl =
      titleAnchor ||
      el.querySelector('#video-title') ||
      el.querySelector('.yt-lockup-metadata-view-model__title') ||
      el.querySelector('.yt-lockup-metadata-view-model-wiz__title') ||
      el.querySelector('.shortsLockupViewModelHostMetadataTitle') ||
      el.querySelector('h3');

    let title = '';
    if (dedicatedTitleEl) {
      title = collapseWhitespace(
        dedicatedTitleEl.getAttribute?.('title') || dedicatedTitleEl.textContent || ''
      );
    }
    if (!title) {
      title = collapseWhitespace(
        fallbackLink.getAttribute?.('title') || fallbackLink.getAttribute?.('aria-label') || ''
      );
    }

    // 6. Extract channel name (handles both <a> links and plain-text lockup/panel rows)
    let channel = '';
    const channelCandidates = [
      el.querySelector('ytd-channel-name yt-formatted-string#text a'),
      el.querySelector('ytd-channel-name #text a'),
      ...Array.from(el.querySelectorAll('ytd-channel-name #text')),
      el.querySelector('#channel-name #text'),
      el.querySelector('#byline'),
      el.querySelector('.yt-content-metadata-view-model__metadata-row a[href^="/@"]'),
      el.querySelector('.yt-content-metadata-view-model__metadata-row a[href^="/channel/"]'),
      el.querySelector('.yt-content-metadata-view-model__metadata-row a'),
      el.querySelector('.yt-content-metadata-view-model-wiz__metadata-row a'),
    ];
    for (const node of channelCandidates) {
      const txt = collapseWhitespace(node?.textContent);
      if (txt) {
        channel = txt;
        break;
      }
    }

    // Fallback for modern yt-lockup-view-model where channel row has no <a> tag (e.g. sidebar)
    if (!channel) {
      const firstMetaRow = el.querySelector(
        '.yt-content-metadata-view-model__metadata-row, .yt-content-metadata-view-model-wiz__metadata-row'
      );
      if (firstMetaRow) {
        const firstSpan =
          firstMetaRow.querySelector('.yt-core-attributed-string') ||
          firstMetaRow.querySelector('span');
        channel = collapseWhitespace(firstSpan?.textContent || firstMetaRow.textContent);
      }
    }

    // 7. Extract duration (scan all badges and pick the valid timestamp, skipping "4K", "LIVE", "CC", etc.)
    const badgeNodes = el.querySelectorAll(
      [
        'ytd-thumbnail-overlay-time-status-renderer #text',
        'ytd-thumbnail-overlay-time-status-renderer span',
        'yt-thumbnail-badge-view-model .yt-badge-shape__text',
        'badge-shape .yt-badge-shape__text',
        'badge-shape .badge-shape-wiz__text',
        '.yt-badge-shape__text',
      ].join(',')
    );

    let durationText = '';
    let durationSec = null;
    for (const node of badgeNodes) {
      const txt = collapseWhitespace(node.textContent);
      const sec = parseDurationToSeconds(txt);
      if (sec !== null) {
        durationText = txt;
        durationSec = sec;
        break;
      }
    }

    const setVideoId = el.dataset?.ytmsSetVideoId || null;
    const inPlaylistList =
      tagName === 'ytd-playlist-video-renderer' ||
      Boolean(el.closest?.('ytd-playlist-video-list-renderer'));
    const inPlaylistPanel =
      tagName === 'ytd-playlist-panel-video-renderer' ||
      Boolean(el.closest?.('ytd-playlist-panel-renderer'));

    return {
      videoId,
      setVideoId,
      title,
      channel,
      durationText,
      durationSec,
      inPlaylistList,
      inPlaylistPanel,
    };
  }

  return {
    VIDEO_ID_RE,
    collapseWhitespace,
    normalizeForSearch,
    getPlaylistContext,
    parseVideoIdFromHref,
    parseDurationToSeconds,
    parseFilterDurationInput,
    compileFilter,
    matchRecordWithFilter,
    applyFilterToSelection,
    findDuplicateKeys,
    buildMoveVideoActions,
    extractVideoIdsFromText,
    formatCsv,
    extractCardInfoFromDOM,
  };
});
