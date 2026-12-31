(() => {
  'use strict';

  if (window.__YT_MULTISELECT_CONTENT_LOADED__) return;
  window.__YT_MULTISELECT_CONTENT_LOADED__ = true;

  const CORE = window.YTMS_CORE;
  const BRIDGE_CHANNEL = 'YT_MULTISELECT_BRIDGE';
  const STORAGE_CLIPBOARD_KEY = 'ytms_clipboard_v1';
  const STORAGE_SETTINGS_KEY = 'ytms_settings_v1';

  const VIDEO_CARD_SELECTORS = [
    'ytd-playlist-video-renderer',
    'ytd-playlist-panel-video-renderer',
    'ytd-rich-item-renderer',
    'ytd-video-renderer',
    'ytd-grid-video-renderer',
    'ytd-compact-video-renderer',
    'yt-lockup-view-model',
  ].join(',');

  // State
  let isActive = false;
  let isLoadingAll = false;
  let stopLoadAllFlag = false;
  let selectedKeys = new Set();
  let cardRegistry = new Map();
  let orderedKeys = [];
  let lastClickedKey = null;
  let keyCounter = 0;
  let clipboardData = { videoIds: [], items: [], mode: 'copy', sourcePlaylistId: null };
  let settings = {
    confirmDelete: true,
    showFloatingButton: true,
    language: 'system',
    hasSeenGuide: false,
  };
  let scanScheduled = false;
  let lastUrl = location.href;
  let navIntervalId = null;

  function isExtensionContextValid() {
    try {
      return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  }

  function teardownIfInvalidated() {
    if (isExtensionContextValid()) return false;
    try {
      observer.disconnect();
    } catch {
      // ignore
    }
    if (navIntervalId) {
      clearInterval(navIntervalId);
      navIntervalId = null;
    }
    return true;
  }

  function t(key, vars) {
    if (window.YTMS_I18N) {
      return window.YTMS_I18N.t(key, vars, settings.language);
    }
    return key;
  }

  function getPlaylistCtx() {
    return CORE.getPlaylistContext(location.pathname, location.search);
  }

  // Bridge RPC
  let rpcId = 0;
  const pendingRpc = new Map();

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.channel !== BRIDGE_CHANNEL || msg.direction !== 'to-isolated') return;
    const entry = pendingRpc.get(msg.id);
    if (!entry) return;
    pendingRpc.delete(msg.id);
    if (msg.ok) entry.resolve(msg.result);
    else entry.reject(new Error(msg.error || 'API error'));
  });

  function callBridge(action, payload = {}) {
    return new Promise((resolve, reject) => {
      const id = ++rpcId;
      const timer = setTimeout(() => {
        pendingRpc.delete(id);
        reject(new Error('YouTube API timeout. Please reload the page and try again.'));
      }, 30000);
      pendingRpc.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      window.postMessage(
        { channel: BRIDGE_CHANNEL, direction: 'to-main', id, action, payload },
        '*'
      );
    });
  }

  // Storage helpers
  async function loadPersistedState() {
    try {
      const data = await chrome.storage.local.get([STORAGE_CLIPBOARD_KEY, STORAGE_SETTINGS_KEY]);
      if (data[STORAGE_CLIPBOARD_KEY]) {
        clipboardData = { ...clipboardData, ...data[STORAGE_CLIPBOARD_KEY] };
      }
      if (data[STORAGE_SETTINGS_KEY]) {
        settings = { ...settings, ...data[STORAGE_SETTINGS_KEY] };
      }
    } catch {
      // ignore if extension context invalidated
    }
  }

  async function saveSettings(partial) {
    settings = { ...settings, ...partial };
    try {
      await chrome.storage.local.set({ [STORAGE_SETTINGS_KEY]: settings });
    } catch {
      // ignore
    }
    refreshLocalizedChrome();
  }

  async function saveClipboard(next) {
    clipboardData = next;
    try {
      await chrome.storage.local.set({ [STORAGE_CLIPBOARD_KEY]: clipboardData });
    } catch {
      // ignore
    }
    updateToolbarUI();
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[STORAGE_SETTINGS_KEY]?.newValue) {
        settings = { ...settings, ...changes[STORAGE_SETTINGS_KEY].newValue };
        refreshLocalizedChrome();
      }
      if (changes[STORAGE_CLIPBOARD_KEY]?.newValue) {
        clipboardData = { ...clipboardData, ...changes[STORAGE_CLIPBOARD_KEY].newValue };
        updateToolbarUI();
      }
    });
  } catch {
    // ignore
  }

  // Toast notification
  let toastTimer = null;
  function showToast(message, type = 'info') {
    let toast = document.getElementById('ytms-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'ytms-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.className = `ytms-toast ytms-toast-${type} ytms-toast-show`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('ytms-toast-show');
    }, 3800);
  }

  // Scan DOM for video cards (handles Polymer/Lit DOM node recycling safely)
  function scanVideoCards() {
    scanScheduled = false;
    const nodes = document.querySelectorAll(VIDEO_CARD_SELECTORS);
    const nextOrdered = [];
    const seenKeys = new Set();

    nodes.forEach((el) => {
      const info = CORE.extractCardInfoFromDOM(el, {
        baseOrigin: location.origin,
        checkVisibility: true,
      });
      if (!info) return;

      let key = el.dataset.ytmsKey;
      const existing = key ? cardRegistry.get(key) : null;

      // Detect Polymer/Lit DOM recycling: same DOM element reused for a different videoId
      if (existing && existing.videoId !== info.videoId) {
        cardRegistry.delete(key);
        selectedKeys.delete(key);
        if (lastClickedKey === key) lastClickedKey = null;
        key = null;
      }

      if (!key) {
        key = `ytms_${++keyCounter}`;
        el.dataset.ytmsKey = key;
      }

      const prev = cardRegistry.get(key);
      const record = {
        key,
        el,
        videoId: info.videoId,
        setVideoId: info.setVideoId || prev?.setVideoId || null,
        title: info.title,
        channel: info.channel,
        durationText: info.durationText,
        durationSec: info.durationSec,
        inPlaylistList: Boolean(info.inPlaylistList),
        inPlaylistPanel: Boolean(info.inPlaylistPanel),
      };
      cardRegistry.set(key, record);
      seenKeys.add(key);
      nextOrdered.push(key);

      ensureCheckboxBadge(el);
      syncCardVisual(el, selectedKeys.has(key));
    });

    for (const [k] of cardRegistry) {
      if (!seenKeys.has(k)) {
        cardRegistry.delete(k);
        selectedKeys.delete(k);
      }
    }

    orderedKeys = nextOrdered;
    updateToolbarUI();
  }

  function scheduleScan() {
    if (teardownIfInvalidated()) return;
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(() => {
      if (teardownIfInvalidated()) return;
      scanVideoCards();
    });
  }

  function ensureCheckboxBadge(el) {
    el.classList.add('ytms-card');
    let badge = el.querySelector(':scope > .ytms-checkbox');
    if (!badge) {
      badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'ytms-checkbox';
      badge.setAttribute('aria-label', t('ariaSelectVideo'));
      badge.innerHTML =
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
      badge.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const currentKey = el.dataset.ytmsKey;
        if (!currentKey) return;
        if (!isActive) setActiveMode(true);
        handleCardToggle(currentKey, e.shiftKey);
      });
      el.appendChild(badge);
    }
  }

  function syncCardVisual(el, isSelected) {
    el.classList.toggle('ytms-selected', isSelected);
    const badge = el.querySelector(':scope > .ytms-checkbox');
    if (badge) {
      badge.classList.toggle('ytms-checked', isSelected);
      badge.setAttribute('aria-pressed', String(isSelected));
    }
  }

  function syncAllCardVisuals() {
    for (const k of orderedKeys) {
      const rec = cardRegistry.get(k);
      if (rec) syncCardVisual(rec.el, selectedKeys.has(k));
    }
  }

  function handleCardToggle(key, isShift) {
    if (!cardRegistry.has(key)) return;

    if (isShift && lastClickedKey && cardRegistry.has(lastClickedKey)) {
      const idxA = orderedKeys.indexOf(lastClickedKey);
      const idxB = orderedKeys.indexOf(key);
      if (idxA !== -1 && idxB !== -1) {
        const start = Math.min(idxA, idxB);
        const end = Math.max(idxA, idxB);
        const targetState = !selectedKeys.has(key);
        for (let i = start; i <= end; i++) {
          const k = orderedKeys[i];
          if (targetState) selectedKeys.add(k);
          else selectedKeys.delete(k);
          const rec = cardRegistry.get(k);
          if (rec) syncCardVisual(rec.el, targetState);
        }
        lastClickedKey = key;
        updateToolbarUI();
        return;
      }
    }

    const willSelect = !selectedKeys.has(key);
    if (willSelect) selectedKeys.add(key);
    else selectedKeys.delete(key);
    const rec = cardRegistry.get(key);
    if (rec) syncCardVisual(rec.el, willSelect);
    lastClickedKey = key;
    updateToolbarUI();
  }

  // Capture-phase click interceptor when Multiselect Mode is ON
  document.addEventListener(
    'click',
    (e) => {
      if (!isActive) return;
      if (e.target.closest('#ytms-bar, #ytms-fab, .ytms-modal-backdrop, .ytms-checkbox')) return;

      const card = e.target.closest('.ytms-card');
      if (!card || !card.dataset.ytmsKey) return;

      // Hold Alt while clicking to use YouTube's native menu/link without exiting Multiselect
      if (e.altKey) return;

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      handleCardToggle(card.dataset.ytmsKey, e.shiftKey);
    },
    true
  );

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName?.toLowerCase();
    const isTyping =
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      document.activeElement?.isContentEditable;

    if (e.altKey && (e.key === 'm' || e.key === 'M')) {
      e.preventDefault();
      setActiveMode(!isActive);
      return;
    }

    if (e.key === 'Escape') {
      const openModal = document.querySelector('.ytms-modal-backdrop');
      if (openModal) {
        if (openModal.dataset.ytmsGuide === 'first') {
          saveSettings({ hasSeenGuide: true });
        }
        openModal.remove();
        return;
      }
    }

    if (!isActive || isTyping) return;

    if (e.key === 'Escape') {
      if (selectedKeys.size > 0) {
        clearSelection();
      } else {
        setActiveMode(false);
      }
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      selectAll();
    }
  });

  // Selection operations
  function getSelectedRecords() {
    const list = [];
    for (const k of orderedKeys) {
      if (selectedKeys.has(k)) {
        const rec = cardRegistry.get(k);
        if (rec) list.push(rec);
      }
    }
    return list;
  }

  function getPlaylistScopeRecords(records) {
    const ctx = getPlaylistCtx();
    if (ctx.isWatchPlaylist) {
      return records.filter((r) => r.inPlaylistPanel);
    }
    if (ctx.isPlaylistPage) {
      const playlistRows = records.filter((r) => r.inPlaylistList);
      return playlistRows.length > 0 ? playlistRows : records;
    }
    return [];
  }

  function getSelectedPlaylistRecords() {
    return getPlaylistScopeRecords(getSelectedRecords());
  }

  function selectAll() {
    for (const k of orderedKeys) {
      selectedKeys.add(k);
    }
    syncAllCardVisuals();
    updateToolbarUI();
  }

  function clearSelection() {
    selectedKeys.clear();
    lastClickedKey = null;
    syncAllCardVisuals();
    updateToolbarUI();
  }

  function invertSelection() {
    for (const k of orderedKeys) {
      if (selectedKeys.has(k)) selectedKeys.delete(k);
      else selectedKeys.add(k);
    }
    syncAllCardVisuals();
    updateToolbarUI();
  }

  function selectDuplicates() {
    const scopeRecs = getPlaylistScopeRecords(
      orderedKeys.map((k) => cardRegistry.get(k)).filter(Boolean)
    );
    const scopeKeys = scopeRecs.length ? scopeRecs.map((r) => r.key) : orderedKeys;
    const dupKeys = CORE.findDuplicateKeys(scopeKeys, cardRegistry, 'first');
    selectedKeys = new Set(dupKeys);
    lastClickedKey = null;
    syncAllCardVisuals();
    updateToolbarUI();

    if (dupKeys.length === 0) {
      showToast(t('toastNoDuplicates'), 'info');
    } else {
      showToast(t('toastDuplicatesSelected', { count: dupKeys.length }), 'success');
    }
  }

  async function toggleLoadFullPlaylist() {
    if (isLoadingAll) {
      stopLoadAllFlag = true;
      return;
    }
    isLoadingAll = true;
    stopLoadAllFlag = false;
    updateToolbarUI();
    showToast(t('toastLoadingAll'), 'info');

    let unchangedRounds = 0;
    let prevCount = orderedKeys.length;

    while (!stopLoadAllFlag && unchangedRounds < 4) {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' });
      await new Promise((r) => setTimeout(r, 900));
      scanVideoCards();
      const curCount = orderedKeys.length;
      if (curCount > prevCount) {
        prevCount = curCount;
        unchangedRounds = 0;
      } else {
        unchangedRounds++;
      }
    }

    isLoadingAll = false;
    stopLoadAllFlag = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    updateToolbarUI();
    showToast(t('toastLoadedTotal', { count: orderedKeys.length }), 'success');
  }

  async function syncSetVideoIdsFromMain() {
    try {
      await callBridge('SYNC_SET_VIDEO_IDS');
      scanVideoCards();
    } catch {
      // fallback
    }
  }

  // Batch Actions
  async function removeSelectedFromCurrentPlaylist(skipConfirm = false) {
    const { playlistId, isEditablePlaylist } = getPlaylistCtx();
    if (!playlistId || !isEditablePlaylist) {
      showToast(t('toastPlaylistOnly'), 'error');
      return false;
    }
    const items = getSelectedPlaylistRecords();
    if (!items.length) {
      showToast(t('toastSelectFirst'), 'error');
      return false;
    }
    if (!skipConfirm && settings.confirmDelete) {
      const ok = window.confirm(t('confirmRemove', { count: items.length }));
      if (!ok) return false;
    }

    setBusy(true, t('busyRemoving', { count: items.length }));
    try {
      await syncSetVideoIdsFromMain();
      const refreshed = getSelectedPlaylistRecords();
      await callBridge('REMOVE_FROM_PLAYLIST', {
        playlistId,
        items: refreshed.map((r) => ({ videoId: r.videoId, setVideoId: r.setVideoId })),
      });
      refreshed.forEach((r) => {
        r.el.remove();
        selectedKeys.delete(r.key);
        cardRegistry.delete(r.key);
      });
      scanVideoCards();
      showToast(t('toastRemoved', { count: refreshed.length }), 'success');
      return true;
    } catch (err) {
      showToast(t('toastError', { error: err.message }), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function moveSelectedPosition(position) {
    const { playlistId, isEditablePlaylist } = getPlaylistCtx();
    if (!playlistId || !isEditablePlaylist) {
      showToast(t('toastPlaylistOnly'), 'error');
      return;
    }
    const items = getSelectedPlaylistRecords();
    if (!items.length) {
      showToast(t('toastSelectFirst'), 'error');
      return;
    }

    const posLabel = position === 'top' ? t('posTop') : t('posBottom');
    setBusy(true, t('busyMovingPos', { pos: posLabel }));
    try {
      await syncSetVideoIdsFromMain();
      const allRecs = getPlaylistScopeRecords(
        orderedKeys.map((k) => cardRegistry.get(k)).filter(Boolean)
      );
      const selectedRecs = getSelectedPlaylistRecords();

      if (allRecs.some((r) => !r.setVideoId)) {
        throw new Error(t('errNoSetVideoIds'));
      }

      const actions = CORE.buildMoveVideoActions(
        allRecs,
        selectedRecs.map((r) => r.setVideoId),
        position
      );

      if (!actions.length) {
        showToast(t('toastAlreadyAtPos', { pos: posLabel }), 'info');
        return;
      }

      await callBridge('MOVE_VIDEOS_ACTIONS', {
        playlistId,
        actions,
      });

      showToast(t('toastMovedPos', { count: selectedRecs.length, pos: posLabel }), 'success');
      setTimeout(() => location.reload(), 900);
    } catch (err) {
      showToast(t('toastError', { error: err.message }), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function copyOrCutSelected(mode) {
    const { playlistId, isEditablePlaylist } = getPlaylistCtx();
    if (mode === 'cut') {
      if (!playlistId || !isEditablePlaylist) {
        showToast(t('toastPlaylistOnly'), 'error');
        return;
      }
      if (!getSelectedPlaylistRecords().length) {
        showToast(t('toastSelectFirst'), 'error');
        return;
      }
      await syncSetVideoIdsFromMain();
    } else if (!getSelectedRecords().length) {
      showToast(t('toastSelectFirst'), 'error');
      return;
    }

    const freshItems = mode === 'cut' ? getSelectedPlaylistRecords() : getSelectedRecords();
    const videoIds = freshItems.map((r) => r.videoId);
    await saveClipboard({
      videoIds,
      items: freshItems.map((r) => ({ videoId: r.videoId, setVideoId: r.setVideoId })),
      mode,
      sourcePlaylistId: mode === 'cut' ? playlistId : null,
    });
    showToast(
      t(mode === 'cut' ? 'toastCut' : 'toastCopied', { count: videoIds.length }),
      'success'
    );
  }

  async function pasteClipboardToCurrentPlaylist() {
    const { playlistId, isEditablePlaylist } = getPlaylistCtx();
    if (!playlistId || !isEditablePlaylist) {
      showToast(t('toastPlaylistOnly'), 'error');
      return;
    }
    if (!clipboardData.videoIds?.length) {
      showToast(t('toastNoClipboard'), 'error');
      return;
    }

    setBusy(true, t('busyPasting', { count: clipboardData.videoIds.length }));
    try {
      await callBridge('ADD_TO_PLAYLIST', {
        playlistId,
        videoIds: clipboardData.videoIds,
      });
      const count = clipboardData.videoIds.length;

      // If videos were Cut from another editable playlist, remove them from the source playlist
      if (
        clipboardData.mode === 'cut' &&
        clipboardData.sourcePlaylistId &&
        clipboardData.sourcePlaylistId !== playlistId
      ) {
        const removePayload =
          clipboardData.items?.length > 0
            ? clipboardData.items
            : clipboardData.videoIds.map((vid) => ({ videoId: vid, setVideoId: null }));
        await callBridge('REMOVE_FROM_PLAYLIST', {
          playlistId: clipboardData.sourcePlaylistId,
          items: removePayload,
        });
      }

      if (clipboardData.mode === 'cut') {
        await saveClipboard({ videoIds: [], items: [], mode: 'copy', sourcePlaylistId: null });
      }
      showToast(t('toastPasted', { count }), 'success');
      setTimeout(() => location.reload(), 900);
    } catch (err) {
      showToast(t('toastError', { error: err.message }), 'error');
    } finally {
      setBusy(false);
    }
  }

  // Modals
  function createModal(title, bodyEl, footerEl, onClose = null) {
    document.querySelectorAll('.ytms-modal-backdrop').forEach((m) => m.remove());
    const backdrop = document.createElement('div');
    backdrop.className = 'ytms-modal-backdrop';

    const close = () => {
      if (onClose) onClose();
      backdrop.remove();
    };

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    const modal = document.createElement('div');
    modal.className = 'ytms-modal';

    const header = document.createElement('div');
    header.className = 'ytms-modal-header';
    const h3 = document.createElement('h3');
    h3.textContent = title;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ytms-icon-btn';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', close);
    header.append(h3, closeBtn);

    const content = document.createElement('div');
    content.className = 'ytms-modal-body';
    content.appendChild(bodyEl);

    modal.append(header, content);
    if (footerEl) {
      footerEl.classList.add('ytms-modal-footer');
      modal.appendChild(footerEl);
    }

    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
    return backdrop;
  }

  function openGuideModal(isFirstLaunch = false) {
    const body = document.createElement('div');
    body.className = 'ytms-guide-body';

    const langBar = document.createElement('div');
    langBar.className = 'ytms-guide-lang-bar';
    const langLabel = document.createElement('span');
    langLabel.textContent = t('settingLanguage');
    const langSelect = document.createElement('select');
    langSelect.className = 'ytms-select ytms-guide-lang-select';
    const langs = window.YTMS_I18N?.LANGUAGES || [];
    langs.forEach((l) => {
      const opt = document.createElement('option');
      opt.value = l.code;
      opt.textContent = l.labelKey ? t(l.labelKey) : l.native;
      if (l.code === settings.language) opt.selected = true;
      langSelect.appendChild(opt);
    });
    langSelect.addEventListener('change', async () => {
      await saveSettings({ language: langSelect.value });
      openGuideModal(isFirstLaunch);
    });
    langBar.append(langLabel, langSelect);
    body.appendChild(langBar);

    const fabToggleRow = document.createElement('label');
    fabToggleRow.className = 'ytms-guide-toggle-row';
    const fabToggleSpan = document.createElement('span');
    fabToggleSpan.textContent = t('settingShowFab');
    const fabToggleCb = document.createElement('input');
    fabToggleCb.type = 'checkbox';
    fabToggleCb.checked = settings.showFloatingButton !== false;
    fabToggleCb.addEventListener('change', () => {
      saveSettings({ showFloatingButton: fabToggleCb.checked });
    });
    fabToggleRow.append(fabToggleSpan, fabToggleCb);
    body.appendChild(fabToggleRow);

    const intro = document.createElement('p');
    intro.className = 'ytms-guide-intro';
    intro.textContent = t('guideWelcome');
    body.appendChild(intro);

    const steps = [
      { title: t('guideStep1Title'), desc: t('guideStep1Desc') },
      { title: t('guideStep2Title'), desc: t('guideStep2Desc') },
      { title: t('guideStep3Title'), desc: t('guideStep3Desc') },
      { title: t('guideStep4Title'), desc: t('guideStep4Desc') },
    ];
    const list = document.createElement('div');
    list.className = 'ytms-guide-steps';
    steps.forEach((s) => {
      const card = document.createElement('div');
      card.className = 'ytms-guide-step';
      const stTitle = document.createElement('div');
      stTitle.className = 'ytms-guide-step-title';
      stTitle.textContent = s.title;
      const stDesc = document.createElement('div');
      stDesc.className = 'ytms-guide-step-desc';
      stDesc.textContent = s.desc;
      card.append(stTitle, stDesc);
      list.appendChild(card);
    });
    body.appendChild(list);

    const footer = document.createElement('div');
    footer.className = 'ytms-modal-footer-split';

    const kofiUrl = window.YTMS_I18N?.KOFI_URL;
    if (kofiUrl) {
      const kofiLink = document.createElement('a');
      kofiLink.href = kofiUrl;
      kofiLink.target = '_blank';
      kofiLink.rel = 'noopener noreferrer';
      kofiLink.className = 'ytms-btn ytms-kofi-link';
      kofiLink.textContent = t('kofiSupport');
      footer.appendChild(kofiLink);
    }

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'ytms-btn ytms-btn-primary';
    okBtn.textContent = t('guideBtnGotIt');
    footer.appendChild(okBtn);

    const markSeen = () => {
      if (!settings.hasSeenGuide) {
        saveSettings({ hasSeenGuide: true });
      }
    };

    const backdrop = createModal(t('guideTitle'), body, footer, markSeen);
    if (isFirstLaunch) backdrop.dataset.ytmsGuide = 'first';

    okBtn.addEventListener('click', () => {
      markSeen();
      backdrop.remove();
    });
  }

  async function openPlaylistPickerModal(mode = 'add') {
    const items = mode === 'move' ? getSelectedPlaylistRecords() : getSelectedRecords();
    if (!items.length) {
      showToast(t('toastSelectFirst'), 'error');
      return;
    }

    const body = document.createElement('div');
    body.className = 'ytms-picker-body';
    body.innerHTML = `<div class="ytms-loading">${escapeHtml(t('loadingPlaylists'))}</div>`;

    const backdrop = createModal(
      t(mode === 'move' ? 'modalMoveTitle' : 'modalAddTitle', { count: items.length }),
      body
    );

    try {
      const playlists = await callBridge('GET_PLAYLISTS', {
        sampleVideoId: items[0].videoId,
      });

      body.innerHTML = '';

      const searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'ytms-input';
      searchInput.placeholder = t('searchPlaylistPlaceholder');
      body.appendChild(searchInput);

      const listEl = document.createElement('div');
      listEl.className = 'ytms-playlist-list';
      body.appendChild(listEl);

      const renderList = (query = '') => {
        listEl.innerHTML = '';
        const qNorm = CORE.normalizeForSearch(query);
        const filtered = playlists.filter((p) =>
          !qNorm ? true : CORE.normalizeForSearch(p.title).includes(qNorm)
        );
        if (!filtered.length) {
          listEl.innerHTML = `<div class="ytms-empty">${escapeHtml(t('noMatchingPlaylists'))}</div>`;
          return;
        }
        filtered.forEach((pl) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'ytms-playlist-item';
          const nameSpan = document.createElement('span');
          nameSpan.className = 'ytms-pl-name';
          nameSpan.textContent = pl.title;
          const badgeSpan = document.createElement('span');
          badgeSpan.className = 'ytms-pl-privacy';
          badgeSpan.textContent = pl.id === 'WL' ? 'WL' : pl.privacy;
          btn.append(nameSpan, badgeSpan);

          btn.addEventListener('click', async () => {
            backdrop.remove();
            const { playlistId: currentPid, isEditablePlaylist } = getPlaylistCtx();
            setBusy(
              true,
              t(mode === 'move' ? 'busyMovingToPl' : 'busyAddingToPl', {
                count: items.length,
                title: pl.title,
              })
            );
            try {
              await callBridge('ADD_TO_PLAYLIST', {
                playlistId: pl.id,
                videoIds: items.map((r) => r.videoId),
              });
              if (
                mode === 'move' &&
                currentPid &&
                isEditablePlaylist &&
                currentPid !== pl.id
              ) {
                setBusy(false);
                await removeSelectedFromCurrentPlaylist(true);
                showToast(
                  t('toastMovedToPl', { count: items.length, title: pl.title }),
                  'success'
                );
              } else {
                showToast(
                  t('toastAddedToPl', { count: items.length, title: pl.title }),
                  'success'
                );
              }
            } catch (err) {
              showToast(t('toastError', { error: err.message }), 'error');
            } finally {
              setBusy(false);
            }
          });
          listEl.appendChild(btn);
        });
      };

      searchInput.addEventListener('input', () => renderList(searchInput.value));
      renderList();

      const createBox = document.createElement('div');
      createBox.className = 'ytms-create-pl';
      createBox.innerHTML = `
        <div class="ytms-create-pl-title">${escapeHtml(t('createPlHeading'))}</div>
        <div class="ytms-create-pl-row">
          <input type="text" class="ytms-input" id="ytms-new-pl-name" placeholder="${escapeHtml(t('createPlPlaceholder'))}" />
          <select class="ytms-select" id="ytms-new-pl-privacy">
            <option value="PRIVATE">${escapeHtml(t('privacyPrivate'))}</option>
            <option value="UNLISTED">${escapeHtml(t('privacyUnlisted'))}</option>
            <option value="PUBLIC">${escapeHtml(t('privacyPublic'))}</option>
          </select>
          <button type="button" class="ytms-btn ytms-btn-primary" id="ytms-new-pl-btn">${escapeHtml(t('btnCreate'))}</button>
        </div>
      `;
      body.appendChild(createBox);

      createBox.querySelector('#ytms-new-pl-btn').addEventListener('click', async () => {
        const title = createBox.querySelector('#ytms-new-pl-name').value.trim();
        const privacyStatus = createBox.querySelector('#ytms-new-pl-privacy').value;
        if (!title) {
          showToast(t('toastEnterPlName'), 'error');
          return;
        }
        backdrop.remove();
        const { playlistId: currentPid, isEditablePlaylist } = getPlaylistCtx();
        setBusy(true, t('busyCreatingPl', { title }));
        try {
          await callBridge('CREATE_PLAYLIST', {
            title,
            privacyStatus,
            videoIds: items.map((r) => r.videoId),
          });
          if (mode === 'move' && currentPid && isEditablePlaylist) {
            setBusy(false);
            await removeSelectedFromCurrentPlaylist(true);
          }
          showToast(t('toastCreatedPl', { title, count: items.length }), 'success');
        } catch (err) {
          showToast(t('toastError', { error: err.message }), 'error');
        } finally {
          setBusy(false);
        }
      });
    } catch (err) {
      body.innerHTML = `<div class="ytms-error">${escapeHtml(t('errLoadPlaylists', { error: err.message }))}</div>`;
    }
  }

  function openFilterModal() {
    const body = document.createElement('div');
    body.className = 'ytms-form-grid';
    body.innerHTML = `
      <label class="ytms-field">
        <span>${escapeHtml(t('filterTitleLabel'))}</span>
        <input type="text" class="ytms-input" id="ytms-f-title" placeholder="${escapeHtml(t('filterTitlePh'))}" />
      </label>
      <label class="ytms-field">
        <span>${escapeHtml(t('filterChannelLabel'))}</span>
        <input type="text" class="ytms-input" id="ytms-f-channel" placeholder="${escapeHtml(t('filterChannelPh'))}" />
      </label>
      <div class="ytms-field-row">
        <label class="ytms-field">
          <span>${escapeHtml(t('filterMinLabel'))}</span>
          <input type="text" inputmode="decimal" class="ytms-input" id="ytms-f-min" placeholder="${escapeHtml(t('filterMinPh'))}" />
        </label>
        <label class="ytms-field">
          <span>${escapeHtml(t('filterMaxLabel'))}</span>
          <input type="text" inputmode="decimal" class="ytms-input" id="ytms-f-max" placeholder="${escapeHtml(t('filterUnlimitedPh'))}" />
        </label>
      </div>
      <label class="ytms-check-row">
        <input type="checkbox" id="ytms-f-regex" />
        <span>${escapeHtml(t('filterRegexLabel'))}</span>
      </label>
      <label class="ytms-field">
        <span>${escapeHtml(t('filterModeLabel'))}</span>
        <select class="ytms-select" id="ytms-f-mode">
          <option value="replace">${escapeHtml(t('filterModeReplace'))}</option>
          <option value="add">${escapeHtml(t('filterModeAdd'))}</option>
          <option value="intersect">${escapeHtml(t('filterModeIntersect'))}</option>
          <option value="remove">${escapeHtml(t('filterModeRemove'))}</option>
        </select>
      </label>
    `;

    const footer = document.createElement('div');
    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'ytms-btn ytms-btn-primary';
    applyBtn.textContent = t('btnApplyFilter');
    footer.appendChild(applyBtn);

    const backdrop = createModal(t('modalFilterTitle'), body, footer);

    const runFilter = () => {
      const titleQuery = body.querySelector('#ytms-f-title').value;
      const channelQuery = body.querySelector('#ytms-f-channel').value;
      const minInput = body.querySelector('#ytms-f-min').value;
      const maxInput = body.querySelector('#ytms-f-max').value;
      const useRegex = body.querySelector('#ytms-f-regex').checked;
      const mode = body.querySelector('#ytms-f-mode').value;

      const compiled = CORE.compileFilter({
        titleQuery,
        channelQuery,
        minInput,
        maxInput,
        useRegex,
      });

      if (!compiled.ok) {
        if (compiled.errorKey === 'toastInvalidRegex') {
          showToast(t('toastInvalidRegex', { error: compiled.errorDetail }), 'error');
        } else if (compiled.errorKey === 'toastInvalidDuration') {
          showToast(t('toastInvalidDuration', { value: compiled.errorDetail }), 'error');
        } else {
          showToast(t(compiled.errorKey), 'error');
        }
        return;
      }

      const { nextSelected, matchedCount } = CORE.applyFilterToSelection({
        orderedKeys,
        cardRegistry,
        currentSelectedKeys: selectedKeys,
        filter: compiled.filter,
        mode,
      });

      selectedKeys = nextSelected;
      syncAllCardVisuals();
      updateToolbarUI();
      backdrop.remove();
      showToast(t('toastFilterMatched', { count: matchedCount }), 'success');
    };

    applyBtn.addEventListener('click', runFilter);
    body.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runFilter();
      }
    });
  }

  function openExportImportModal() {
    const selected = getSelectedRecords();
    const all = orderedKeys.map((k) => cardRegistry.get(k)).filter(Boolean);
    const source = selected.length ? selected : all;
    const { playlistId, isEditablePlaylist } = getPlaylistCtx();
    const canImport = Boolean(playlistId && isEditablePlaylist);

    const exportHeading = selected.length
      ? t('exportHeadingSelected', { count: selected.length })
      : t('exportHeadingAll', { count: all.length });
    const importHeading = canImport ? t('importHeadingPl') : t('importHeadingNoPl');

    const body = document.createElement('div');
    body.className = 'ytms-form-grid';
    body.innerHTML = `
      <div class="ytms-section-title">${escapeHtml(exportHeading)}</div>
      <div class="ytms-btn-row">
        <button type="button" class="ytms-btn" id="ytms-exp-urls">${escapeHtml(t('btnCopyUrls'))}</button>
        <button type="button" class="ytms-btn" id="ytms-exp-csv">${escapeHtml(t('btnDownloadCsv'))}</button>
        <button type="button" class="ytms-btn" id="ytms-exp-json">${escapeHtml(t('btnDownloadJson'))}</button>
      </div>
      <hr class="ytms-divider" />
      <div class="ytms-section-title">${escapeHtml(importHeading)}</div>
      <textarea class="ytms-textarea" id="ytms-imp-text" rows="5" placeholder="${escapeHtml(t('importPlaceholder'))}"></textarea>
      <button type="button" class="ytms-btn ytms-btn-primary" id="ytms-imp-btn" ${canImport ? '' : 'disabled'}>${escapeHtml(t('btnImportAdd'))}</button>
    `;

    const backdrop = createModal(t('modalExportTitle'), body);

    body.querySelector('#ytms-exp-urls').addEventListener('click', async () => {
      const text = source.map((r) => `https://www.youtube.com/watch?v=${r.videoId}`).join('\n');
      await navigator.clipboard.writeText(text);
      showToast(t('toastUrlsCopied', { count: source.length }), 'success');
    });

    body.querySelector('#ytms-exp-csv').addEventListener('click', () => {
      const csv = CORE.formatCsv(source);
      downloadFile(csv, 'youtube-playlist.csv', 'text/csv;charset=utf-8');
      showToast(t('toastCsvDownloaded'), 'success');
    });

    body.querySelector('#ytms-exp-json').addEventListener('click', () => {
      const json = JSON.stringify(
        source.map((r) => ({
          videoId: r.videoId,
          title: r.title,
          channel: r.channel,
          duration: r.durationText,
          url: `https://www.youtube.com/watch?v=${r.videoId}`,
        })),
        null,
        2
      );
      downloadFile(json, 'youtube-playlist.json', 'application/json;charset=utf-8');
      showToast(t('toastJsonDownloaded'), 'success');
    });

    body.querySelector('#ytms-imp-btn').addEventListener('click', async () => {
      if (!canImport) return;
      const raw = body.querySelector('#ytms-imp-text').value;
      const ids = CORE.extractVideoIdsFromText(raw);
      if (!ids.length) {
        showToast(t('toastNoValidIds'), 'error');
        return;
      }
      backdrop.remove();
      setBusy(true, t('busyImporting', { count: ids.length }));
      try {
        await callBridge('ADD_TO_PLAYLIST', { playlistId, videoIds: ids });
        showToast(t('toastPasted', { count: ids.length }), 'success');
        setTimeout(() => location.reload(), 900);
      } catch (err) {
        showToast(t('toastError', { error: err.message }), 'error');
      } finally {
        setBusy(false);
      }
    });
  }

  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function setBusy(busy, message = '') {
    const bar = document.getElementById('ytms-bar');
    if (!bar) return;
    bar.classList.toggle('ytms-busy', busy);
    const status = bar.querySelector('#ytms-status-text');
    if (status && busy && message) {
      status.textContent = message;
    } else if (!busy) {
      updateToolbarUI();
    }
  }

  function buildBarInnerHtml() {
    return `
      <div class="ytms-bar-left">
        <span class="ytms-badge-count" id="ytms-status-text"></span>
        <button type="button" class="ytms-btn" data-act="select-all" title="${escapeHtml(t('tipAll'))}">${escapeHtml(t('btnAll'))}</button>
        <button type="button" class="ytms-btn" data-act="clear" title="${escapeHtml(t('tipClear'))}">${escapeHtml(t('btnClear'))}</button>
        <button type="button" class="ytms-btn" data-act="invert" title="${escapeHtml(t('tipInvert'))}">${escapeHtml(t('btnInvert'))}</button>
        <button type="button" class="ytms-btn" data-act="filter" title="${escapeHtml(t('tipFilter'))}">${escapeHtml(t('btnFilter'))}</button>
        <button type="button" class="ytms-btn ytms-pl-view-only" data-act="dups" title="${escapeHtml(t('tipDups'))}">${escapeHtml(t('btnDups'))}</button>
        <button type="button" class="ytms-btn ytms-pl-page-only" data-act="load-all" id="ytms-load-all-btn" title="${escapeHtml(t('tipLoadAll'))}">${escapeHtml(t('btnLoadAll'))}</button>
      </div>
      <div class="ytms-bar-right">
        <button type="button" class="ytms-btn ytms-btn-primary" data-act="add" title="${escapeHtml(t('tipAddPl'))}">${escapeHtml(t('btnAddPl'))}</button>
        <button type="button" class="ytms-btn ytms-pl-edit-only" data-act="move-pl" title="${escapeHtml(t('tipMovePl'))}">${escapeHtml(t('btnMovePl'))}</button>
        <button type="button" class="ytms-btn ytms-pl-edit-only" data-act="move-top" title="${escapeHtml(t('tipMoveTop'))}">${escapeHtml(t('btnMoveTop'))}</button>
        <button type="button" class="ytms-btn ytms-pl-edit-only" data-act="move-bottom" title="${escapeHtml(t('tipMoveBottom'))}">${escapeHtml(t('btnMoveBottom'))}</button>
        <button type="button" class="ytms-btn" data-act="copy" title="${escapeHtml(t('tipCopy'))}">${escapeHtml(t('btnCopy'))}</button>
        <button type="button" class="ytms-btn ytms-pl-edit-only" data-act="cut" title="${escapeHtml(t('tipCut'))}">${escapeHtml(t('btnCut'))}</button>
        <button type="button" class="ytms-btn ytms-pl-edit-only" data-act="paste" id="ytms-paste-btn" title="${escapeHtml(t('tipPaste'))}">${escapeHtml(t('btnPaste'))}</button>
        <button type="button" class="ytms-btn" data-act="export" title="${escapeHtml(t('tipExport'))}">${escapeHtml(t('btnExport'))}</button>
        <button type="button" class="ytms-btn ytms-btn-danger ytms-pl-edit-only" data-act="remove" title="${escapeHtml(t('tipRemove'))}">${escapeHtml(t('btnRemove'))}</button>
        <button type="button" class="ytms-icon-btn" data-act="guide" title="${escapeHtml(t('tipGuideBtn'))}">${escapeHtml(t('btnGuideShort'))}</button>
        <button type="button" class="ytms-icon-btn" data-act="close" title="${escapeHtml(t('tipClose'))}">✕</button>
      </div>
    `;
  }

  function ensureUI() {
    if (!document.getElementById('ytms-fab')) {
      const fab = document.createElement('button');
      fab.id = 'ytms-fab';
      fab.type = 'button';
      fab.title = t('fabTitle');
      fab.innerHTML = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="9 11 12 14 22 4"></polyline>
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
        </svg>
        <span id="ytms-fab-label">${escapeHtml(t('fabLabel'))}</span>
      `;
      fab.addEventListener('click', () => setActiveMode(!isActive));
      document.body.appendChild(fab);
    }

    if (!document.getElementById('ytms-bar')) {
      const bar = document.createElement('div');
      bar.id = 'ytms-bar';
      bar.innerHTML = buildBarInnerHtml();

      bar.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-act]');
        if (!btn) return;
        const act = btn.dataset.act;
        switch (act) {
          case 'select-all':
            selectAll();
            break;
          case 'clear':
            clearSelection();
            break;
          case 'invert':
            invertSelection();
            break;
          case 'filter':
            openFilterModal();
            break;
          case 'dups':
            selectDuplicates();
            break;
          case 'load-all':
            toggleLoadFullPlaylist();
            break;
          case 'add':
            openPlaylistPickerModal('add');
            break;
          case 'move-pl':
            openPlaylistPickerModal('move');
            break;
          case 'move-top':
            moveSelectedPosition('top');
            break;
          case 'move-bottom':
            moveSelectedPosition('bottom');
            break;
          case 'copy':
            copyOrCutSelected('copy');
            break;
          case 'cut':
            copyOrCutSelected('cut');
            break;
          case 'paste':
            pasteClipboardToCurrentPlaylist();
            break;
          case 'export':
            openExportImportModal();
            break;
          case 'remove':
            removeSelectedFromCurrentPlaylist(false);
            break;
          case 'guide':
            openGuideModal(false);
            break;
          case 'close':
            setActiveMode(false);
            break;
        }
      });

      document.body.appendChild(bar);
    }
  }

  function refreshLocalizedChrome() {
    const fab = document.getElementById('ytms-fab');
    if (fab) {
      fab.title = t('fabTitle');
      const lbl = fab.querySelector('#ytms-fab-label');
      if (lbl) lbl.textContent = t('fabLabel');
    }
    const bar = document.getElementById('ytms-bar');
    if (bar) {
      bar.innerHTML = buildBarInnerHtml();
    }
    document.querySelectorAll('.ytms-checkbox').forEach((cb) => {
      cb.setAttribute('aria-label', t('ariaSelectVideo'));
    });
    updateToolbarUI();
  }

  function isPlayerFullscreen() {
    if (
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement
    ) {
      return true;
    }
    if (document.querySelector('ytd-watch-flexy[fullscreen]:not([hidden])')) {
      return true;
    }
    const fsPlayer = document.querySelector('#movie_player.ytp-fullscreen');
    if (fsPlayer && fsPlayer.offsetParent !== null) {
      return true;
    }
    return false;
  }

  function syncFullscreenState() {
    document.documentElement.classList.toggle('ytms-fullscreen', isPlayerFullscreen());
  }

  function updateToolbarUI() {
    ensureUI();
    syncFullscreenState();
    const fab = document.getElementById('ytms-fab');
    const bar = document.getElementById('ytms-bar');
    const { isPlaylist, isPlaylistPage, isEditablePlaylist } = getPlaylistCtx();

    document.documentElement.classList.toggle('ytms-active', isActive);
    document.documentElement.classList.toggle('ytms-hide-fab', settings.showFloatingButton === false);
    fab.classList.toggle('ytms-fab-active', isActive);
    bar.classList.toggle('ytms-bar-open', isActive);
    bar.classList.toggle('ytms-is-playlist-view', isPlaylist);
    bar.classList.toggle('ytms-is-playlist-page', isPlaylistPage);
    bar.classList.toggle('ytms-is-playlist-edit', isEditablePlaylist);

    const status = bar.querySelector('#ytms-status-text');
    if (status && !bar.classList.contains('ytms-busy')) {
      status.textContent = t('barCount', {
        selected: selectedKeys.size,
        loaded: orderedKeys.length,
      });
    }

    const loadBtn = bar.querySelector('#ytms-load-all-btn');
    if (loadBtn) {
      loadBtn.textContent = isLoadingAll ? t('btnStop') : t('btnLoadAll');
      loadBtn.classList.toggle('ytms-btn-warn', isLoadingAll);
    }

    const pasteBtn = bar.querySelector('#ytms-paste-btn');
    if (pasteBtn) {
      const n = clipboardData.videoIds?.length || 0;
      pasteBtn.textContent = n > 0 ? t('btnPasteCount', { count: n }) : t('btnPaste');
      pasteBtn.disabled = n === 0;
    }
  }

  function setActiveMode(next) {
    isActive = Boolean(next);
    if (!isActive) {
      clearSelection();
      if (isLoadingAll) stopLoadAllFlag = true;
    } else {
      scanVideoCards();
      if (getPlaylistCtx().isEditablePlaylist) {
        syncSetVideoIdsFromMain();
      }
    }
    updateToolbarUI();
  }

  // Firefox & Chrome safe message listener
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('YTMS_')) {
      return false;
    }
    if (msg.type === 'YTMS_GET_STATE') {
      const { isPlaylist, isEditablePlaylist } = getPlaylistCtx();
      sendResponse({
        isActive,
        selectedCount: selectedKeys.size,
        loadedCount: orderedKeys.length,
        isPlaylist,
        isEditablePlaylist,
        settings,
      });
      return false;
    }
    if (msg.type === 'YTMS_TOGGLE_MODE') {
      setActiveMode(typeof msg.value === 'boolean' ? msg.value : !isActive);
      sendResponse({ isActive });
      return false;
    }
    if (msg.type === 'YTMS_UPDATE_SETTINGS') {
      saveSettings(msg.settings || {}).then(() => {
        sendResponse({ ok: true, settings });
      });
      return true;
    }
    if (msg.type === 'YTMS_OPEN_GUIDE') {
      openGuideModal(false);
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });

  // Handle YouTube SPA navigation
  function onNavigate() {
    if (teardownIfInvalidated()) return;
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    if (isLoadingAll) stopLoadAllFlag = true;
    clearSelection();
    cardRegistry.clear();
    orderedKeys = [];
    setTimeout(() => {
      if (teardownIfInvalidated()) return;
      scanVideoCards();
      if (isActive && getPlaylistCtx().isEditablePlaylist) {
        syncSetVideoIdsFromMain();
      }
    }, 500);
  }

  window.addEventListener('yt-navigate-finish', onNavigate);
  document.addEventListener('fullscreenchange', syncFullscreenState);
  document.addEventListener('webkitfullscreenchange', syncFullscreenState);
  document.addEventListener('mozfullscreenchange', syncFullscreenState);
  navIntervalId = setInterval(onNavigate, 1000);

  const observer = new MutationObserver(() => {
    scheduleScan();
  });

  async function init() {
    await loadPersistedState();
    ensureUI();
    syncFullscreenState();
    scanVideoCards();
    observer.observe(document.body, { childList: true, subtree: true });

    if (!settings.hasSeenGuide) {
      setTimeout(() => {
        if (!settings.hasSeenGuide && !document.querySelector('.ytms-modal-backdrop')) {
          openGuideModal(true);
        }
      }, 900);
    }
  }

  init();
})();
