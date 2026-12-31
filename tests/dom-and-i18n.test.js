const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CORE = require('../core.js');
const I18N = require('../i18n.js');

/**
 * Minimal, dependency-free DOM tree mock supporting tag/id/class/attribute selectors
 * used by extractCardInfoFromDOM across YouTube's Polymer and Lit renderers.
 */
class MockElement {
  constructor(tagName, attrs = {}, children = [], text = '') {
    this.tagName = tagName.toUpperCase();
    this.attrs = { ...attrs };
    this.dataset = {};
    this.children = [];
    this.parentElement = null;
    this._text = text;
    this.offsetParent = {}; // visible by default

    for (const child of children) {
      if (typeof child === 'string') {
        this._text += child;
      } else if (child) {
        child.parentElement = this;
        this.children.push(child);
      }
    }
  }

  get textContent() {
    return this._text + this.children.map((c) => c.textContent).join('');
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }

  hasAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name);
  }

  matches(selectorGroup) {
    return selectorGroup
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .some((sel) => this._matchesComplex(sel));
  }

  _matchesComplex(complexSel) {
    const parts = complexSel.trim().split(/\s+/);
    let curr = this;
    for (let i = parts.length - 1; i >= 0; i--) {
      if (!curr) return false;
      if (i === parts.length - 1) {
        if (!curr._matchesSimple(parts[i])) return false;
      } else {
        let anc = curr.parentElement;
        while (anc && !anc._matchesSimple(parts[i])) {
          anc = anc.parentElement;
        }
        if (!anc) return false;
        curr = anc;
      }
    }
    return true;
  }

  _matchesSimple(simple) {
    let rest = simple;
    // Attribute matchers: [attr], [attr*="val"], [attr^="val"]
    const attrRegex = /\[([a-zA-Z0-9_-]+)(?:(\*=|\^=)"([^"]*)")?\]/g;
    let m;
    while ((m = attrRegex.exec(simple)) !== null) {
      const [, attrName, op, expected] = m;
      const actual = this.getAttribute(attrName);
      if (actual === null) return false;
      if (op === '*=' && !actual.includes(expected)) return false;
      if (op === '^=' && !actual.startsWith(expected)) return false;
    }
    rest = rest.replace(attrRegex, '');

    // ID matcher
    const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      if (this.getAttribute('id') !== idMatch[1]) return false;
      rest = rest.replace(idMatch[0], '');
    }

    // Class matchers
    const classMatches = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
    if (classMatches.length) {
      const elClasses = (this.getAttribute('class') || '').split(/\s+/).filter(Boolean);
      for (const cm of classMatches) {
        if (!elClasses.includes(cm[1])) return false;
      }
      rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');
    }

    // Tag matcher
    const tag = rest.trim();
    if (tag && tag !== '*' && this.tagName.toLowerCase() !== tag.toLowerCase()) {
      return false;
    }
    return true;
  }

  closest(selectorGroup) {
    let curr = this;
    while (curr) {
      if (curr.matches(selectorGroup)) return curr;
      curr = curr.parentElement;
    }
    return null;
  }

  querySelectorAll(selectorGroup) {
    const results = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selectorGroup)) results.push(child);
        walk(child);
      }
    };
    walk(this);
    return results;
  }

  querySelector(selectorGroup) {
    return this.querySelectorAll(selectorGroup)[0] || null;
  }
}

const h = (tag, attrs, children, text) => new MockElement(tag, attrs, children, text);

test('DOM Extraction: Modern 2026 yt-lockup-view-model with multi-badges (4K + timestamp) and plain-text channel', () => {
  const lockup = h('yt-lockup-view-model', {}, [
    // Thumbnail comes FIRST in DOM and contains "4K" badge before "14:22" badge!
    h('a', { class: 'yt-lockup-view-model__content-image', href: '/watch?v=dQw4w9WgXcQ' }, [
      h('badge-shape', {}, [h('div', { class: 'yt-badge-shape__text' }, [], '4K')]),
      h('badge-shape', {}, [h('div', { class: 'yt-badge-shape__text' }, [], '14:22')]),
    ]),
    h('div', { class: 'yt-lockup-metadata-view-model' }, [
      h('h3', {}, [
        h(
          'a',
          { class: 'yt-lockup-metadata-view-model__title', href: '/watch?v=dQw4w9WgXcQ' },
          [h('span', { class: 'yt-core-attributed-string' }, [], '  Modern Lit Video Title  ')]
        ),
      ]),
      // Plain-text channel row without <a> (common in sidebar & playlist lockups)
      h('yt-content-metadata-view-model', {}, [
        h('div', { class: 'yt-content-metadata-view-model__metadata-row' }, [
          h('span', { class: 'yt-core-attributed-string' }, [], 'Fireship'),
        ]),
        h('div', { class: 'yt-content-metadata-view-model__metadata-row' }, [
          h('span', {}, [], '120K views • 3 hours ago'),
        ]),
      ]),
    ]),
  ]);

  const info = CORE.extractCardInfoFromDOM(lockup, { checkVisibility: false });
  assert.deepEqual(info, {
    videoId: 'dQw4w9WgXcQ',
    setVideoId: null,
    title: 'Modern Lit Video Title',
    channel: 'Fireship',
    durationText: '14:22',
    durationSec: 862,
    inPlaylistList: false,
    inPlaylistPanel: false,
  });
});

test('DOM Extraction: Nested yt-lockup-view-model inside ytd-rich-item-renderer is skipped to prevent double checkboxes', () => {
  const innerLockup = h('yt-lockup-view-model', {}, [
    h('a', { class: 'yt-lockup-metadata-view-model__title', href: '/watch?v=9bZkp7q19f0' }, [], 'Gangnam Style'),
  ]);
  const outerRichItem = h('ytd-rich-item-renderer', {}, [innerLockup]);

  assert.notEqual(CORE.extractCardInfoFromDOM(outerRichItem, { checkVisibility: false }), null);
  assert.equal(CORE.extractCardInfoFromDOM(innerLockup, { checkVisibility: false }), null);
});

test('DOM Extraction: Watch page playlist panel (span#video-title + span#byline) and classic playlist row', () => {
  const panelRow = h('ytd-playlist-panel-video-renderer', {}, [
    h('a', { id: 'wc-endpoint', href: '/watch?v=3JZ_D3ELwOQ&list=PL123&index=4' }, [
      h('ytd-thumbnail-overlay-time-status-renderer', {}, [
        h('span', { id: 'text' }, [], ' 4:05 '),
      ]),
      h('span', { id: 'video-title', title: 'Panel Video Title' }, [], 'Panel Video Title'),
      h('span', { id: 'byline' }, [], 'Panel Channel'),
    ]),
  ]);
  panelRow.dataset.ytmsSetVideoId = 'SET_ID_99';

  const info = CORE.extractCardInfoFromDOM(panelRow, { checkVisibility: false });
  assert.deepEqual(info, {
    videoId: '3JZ_D3ELwOQ',
    setVideoId: 'SET_ID_99',
    title: 'Panel Video Title',
    channel: 'Panel Channel',
    durationText: '4:05',
    durationSec: 245,
    inPlaylistList: false,
    inPlaylistPanel: true,
  });
});

test('DOM Extraction: Skips Playlist Collection folder cards and Ad slots', () => {
  const playlistCollectionLockup = h('yt-lockup-view-model', {}, [
    h('yt-collection-thumbnail-view-model', {}, [
      h('a', { href: '/watch?v=dQw4w9WgXcQ&list=PL999' }, [], ''),
    ]),
    h('a', { href: '/playlist?list=PL999' }, [], 'View full playlist'),
  ]);
  assert.equal(CORE.extractCardInfoFromDOM(playlistCollectionLockup, { checkVisibility: false }), null);

  const adRichItem = h('ytd-rich-item-renderer', {}, [
    h('ytd-ad-slot-renderer', {}, [
      h('a', { href: '/watch?v=dQw4w9WgXcQ' }, [], 'Sponsored Ad'),
    ]),
  ]);
  assert.equal(CORE.extractCardInfoFromDOM(adRichItem, { checkVisibility: false }), null);
});

test('i18n: All 6 languages have 100% key parity, non-empty strings, and identical {placeholder} tokens', () => {
  const baseDict = I18N.TRANSLATIONS.en;
  const baseKeys = Object.keys(baseDict).sort();
  assert.ok(baseKeys.length > 90, 'Expected comprehensive translation dictionary');

  const extractPlaceholders = (s) =>
    [...String(s).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();

  for (const lang of I18N.SUPPORTED) {
    const dict = I18N.TRANSLATIONS[lang];
    assert.ok(dict, `Missing dictionary for language: ${lang}`);
    const keys = Object.keys(dict).sort();

    assert.deepEqual(keys, baseKeys, `Key mismatch in language "${lang}"`);

    for (const k of baseKeys) {
      assert.equal(typeof dict[k], 'string', `${lang}.${k} must be a string`);
      assert.ok(dict[k].trim().length > 0, `${lang}.${k} must not be empty`);
      assert.deepEqual(
        extractPlaceholders(dict[k]),
        extractPlaceholders(baseDict[k]),
        `Placeholder mismatch in ${lang}.${k}: "${dict[k]}" vs "${baseDict[k]}"`
      );
    }
  }
});

test('All extension JavaScript and JSON files have valid syntax and manifest references existing files', () => {
  const rootDir = path.resolve(__dirname, '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  const referencedFiles = [
    manifest.action.default_popup,
    ...Object.values(manifest.icons),
    ...manifest.content_scripts.flatMap((cs) => [...(cs.js || []), ...(cs.css || [])]),
    'popup.js',
    'popup.css',
  ];

  for (const rel of referencedFiles) {
    const full = path.join(rootDir, rel);
    assert.ok(fs.existsSync(full), `Referenced file missing: ${rel}`);
    if (rel.endsWith('.js')) {
      const src = fs.readFileSync(full, 'utf8');
      assert.doesNotThrow(() => new vm.Script(src, { filename: rel }), `Syntax error in ${rel}`);
    }
  }
});

test('i18n: getSystemLang gracefully falls back to navigator.language if extension context is invalidated', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '..', 'i18n.js'), 'utf8');
  const sandbox = {
    globalThis: {},
    navigator: { language: 'tr-TR' },
    chrome: {
      i18n: {
        getUILanguage() {
          throw new Error('Extension context invalidated.');
        },
      },
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox, { filename: 'i18n.js' });
  assert.equal(sandbox.YTMS_I18N.getSystemLang(), 'tr');
  assert.equal(sandbox.YTMS_I18N.t('settingShowFab', null, 'system'), 'Sağ alttaki Multiselect butonunu göster');
});
