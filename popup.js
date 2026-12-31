const STORAGE_SETTINGS_KEY = 'ytms_settings_v1';

const statusPill = document.getElementById('status-pill');
const toggleBtn = document.getElementById('toggle-btn');
const showFabCb = document.getElementById('show-fab');
const confirmDeleteCb = document.getElementById('confirm-delete');
const langSelect = document.getElementById('lang-select');
const openPageGuideBtn = document.getElementById('open-page-guide-btn');
const kofiBtn = document.getElementById('kofi-btn');

let activeTabId = null;
let tabStatus = 'checking'; // 'checking' | 'not_youtube' | 'reload' | 'ready'
let currentPageState = null;
let settings = {
  confirmDelete: true,
  showFloatingButton: true,
  language: 'system',
  hasSeenGuide: false,
};

function t(key, vars) {
  return window.YTMS_I18N.t(key, vars, settings.language);
}

function populateLanguageSelect() {
  langSelect.innerHTML = '';
  for (const l of window.YTMS_I18N.LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = l.code;
    opt.textContent = l.labelKey ? t(l.labelKey) : l.native;
    if (l.code === settings.language) opt.selected = true;
    langSelect.appendChild(opt);
  }
}

function renderTranslations() {
  populateLanguageSelect();

  document.getElementById('app-name').textContent = t('appName');
  document.getElementById('app-sub').textContent = t('appSubtitle');
  document.getElementById('tab-home').textContent = t('tabHome');
  document.getElementById('tab-guide').textContent = t('tabGuide');
  document.getElementById('status-label').textContent = t('statusLabel');
  document.getElementById('lang-label').textContent = t('settingLanguage');
  document.getElementById('show-fab-label').textContent = t('settingShowFab');
  document.getElementById('confirm-label').textContent = t('settingConfirmDelete');
  document.getElementById('shortcuts-title').textContent = t('shortcutsTitle');
  document.getElementById('sc-toggle').textContent = t('scToggle');
  document.getElementById('sc-range').textContent = t('scRange');
  document.getElementById('sc-range-key').textContent = t('scRangeKey');
  document.getElementById('sc-all').textContent = t('scAll');
  document.getElementById('sc-esc').textContent = t('scEsc');

  document.getElementById('guide-welcome').textContent = t('guideWelcome');
  document.getElementById('g-s1-t').textContent = t('guideStep1Title');
  document.getElementById('g-s1-d').textContent = t('guideStep1Desc');
  document.getElementById('g-s2-t').textContent = t('guideStep2Title');
  document.getElementById('g-s2-d').textContent = t('guideStep2Desc');
  document.getElementById('g-s3-t').textContent = t('guideStep3Title');
  document.getElementById('g-s3-d').textContent = t('guideStep3Desc');
  document.getElementById('g-s4-t').textContent = t('guideStep4Title');
  document.getElementById('g-s4-d').textContent = t('guideStep4Desc');
  openPageGuideBtn.textContent = t('guideShowOnPage');

  if (kofiBtn) {
    kofiBtn.textContent = t('kofiSupport');
    if (window.YTMS_I18N.KOFI_URL) {
      kofiBtn.href = window.YTMS_I18N.KOFI_URL;
    }
  }

  renderTabStatus();
}

function renderTabStatus() {
  if (tabStatus === 'checking') {
    statusPill.textContent = t('statusChecking');
    statusPill.classList.remove('on');
    toggleBtn.disabled = true;
    openPageGuideBtn.disabled = true;
    return;
  }
  if (tabStatus === 'not_youtube') {
    statusPill.textContent = t('statusNotYoutube');
    statusPill.classList.remove('on');
    toggleBtn.textContent = t('btnOpenYoutube');
    toggleBtn.disabled = true;
    openPageGuideBtn.disabled = true;
    return;
  }
  if (tabStatus === 'reload') {
    statusPill.textContent = t('statusReload');
    statusPill.classList.remove('on');
    toggleBtn.textContent = t('btnReloadYoutube');
    toggleBtn.disabled = true;
    openPageGuideBtn.disabled = true;
    return;
  }

  toggleBtn.disabled = false;
  openPageGuideBtn.disabled = false;
  if (currentPageState?.isActive) {
    statusPill.textContent = t('statusActive', {
      selected: currentPageState.selectedCount,
      loaded: currentPageState.loadedCount,
    });
    statusPill.classList.add('on');
    toggleBtn.textContent = t('btnDisableMode');
  } else {
    statusPill.textContent = t('statusOff');
    statusPill.classList.remove('on');
    toggleBtn.textContent = t('btnEnableMode');
  }
}

async function saveSettings(partial) {
  settings = { ...settings, ...partial };
  await chrome.storage.local.set({ [STORAGE_SETTINGS_KEY]: settings });
  if (activeTabId && tabStatus === 'ready') {
    try {
      await chrome.tabs.sendMessage(activeTabId, {
        type: 'YTMS_UPDATE_SETTINGS',
        settings,
      });
    } catch {
      // storage.onChanged will still sync
    }
  }
  renderTranslations();
}

// Tabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `panel-${target}`);
    });
  });
});

toggleBtn.addEventListener('click', async () => {
  if (!activeTabId || tabStatus !== 'ready') return;
  await chrome.tabs.sendMessage(activeTabId, { type: 'YTMS_TOGGLE_MODE' });
  currentPageState = await chrome.tabs.sendMessage(activeTabId, { type: 'YTMS_GET_STATE' });
  renderTabStatus();
});

openPageGuideBtn.addEventListener('click', async () => {
  if (!activeTabId || tabStatus !== 'ready') return;
  await chrome.tabs.sendMessage(activeTabId, { type: 'YTMS_OPEN_GUIDE' });
  window.close();
});

langSelect.addEventListener('change', () => {
  saveSettings({ language: langSelect.value });
});

showFabCb.addEventListener('change', () => {
  saveSettings({ showFloatingButton: showFabCb.checked });
});

confirmDeleteCb.addEventListener('change', () => {
  saveSettings({ confirmDelete: confirmDeleteCb.checked });
});

async function init() {
  const stored = await chrome.storage.local.get(STORAGE_SETTINGS_KEY);
  if (stored[STORAGE_SETTINGS_KEY]) {
    settings = { ...settings, ...stored[STORAGE_SETTINGS_KEY] };
  }
  showFabCb.checked = settings.showFloatingButton !== false;
  confirmDeleteCb.checked = Boolean(settings.confirmDelete);
  renderTranslations();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.startsWith('https://www.youtube.com/')) {
    tabStatus = 'not_youtube';
    renderTabStatus();
    return;
  }

  activeTabId = tab.id;
  try {
    currentPageState = await chrome.tabs.sendMessage(activeTabId, { type: 'YTMS_GET_STATE' });
    tabStatus = 'ready';
    if (currentPageState?.settings) {
      settings = { ...settings, ...currentPageState.settings };
      showFabCb.checked = settings.showFloatingButton !== false;
      confirmDeleteCb.checked = Boolean(settings.confirmDelete);
    }
    renderTranslations();
  } catch {
    tabStatus = 'reload';
    renderTabStatus();
  }
}

init();
