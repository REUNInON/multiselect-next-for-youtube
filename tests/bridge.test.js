const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

function createBridgeSandbox({ cookie = 'SAPISID=test_sapisid_123; __Secure-3PAPISID=test_3p_456', domNodes = [], fetchHandler } = {}) {
  const listeners = [];
  const outbox = [];

  const win = {
    location: { origin: 'https://www.youtube.com' },
    ytcfg: {
      get(key) {
        const map = {
          INNERTUBE_API_KEY: 'AIzaFakeKey123',
          INNERTUBE_CONTEXT: { client: { clientName: 'WEB', clientVersion: '2.20261230.00.00' } },
          SESSION_INDEX: '2',
          DELEGATED_SESSION_ID: 'page_id_brand_99',
          VISITOR_DATA: 'visitor_abc',
          INNERTUBE_CLIENT_VERSION: '2.20261230.00.00',
        };
        return map[key];
      },
    },
    addEventListener(type, fn) {
      if (type === 'message') listeners.push(fn);
    },
    postMessage(data) {
      if (data?.direction === 'to-isolated') {
        outbox.push(data);
      }
    },
  };

  const sandbox = {
    window: win,
    location: win.location,
    document: {
      cookie,
      querySelectorAll() {
        return domNodes;
      },
    },
    TextEncoder,
    crypto: crypto.webcrypto,
    WeakSet,
    Set,
    Array,
    Object,
    String,
    Math,
    Date,
    RegExp,
    Error,
    encodeURIComponent,
    decodeURIComponent,
    fetch: fetchHandler || (async () => ({ ok: true, json: async () => ({ status: 'STATUS_SUCCEEDED' }) })),
  };

  const bridgeSrc = fs.readFileSync(path.resolve(__dirname, '..', 'innertube-bridge.js'), 'utf8');
  vm.runInNewContext(bridgeSrc, sandbox, { filename: 'innertube-bridge.js' });

  async function sendRpc(id, action, payload) {
    for (const fn of listeners) {
      await fn({
        source: win,
        data: { channel: 'YT_MULTISELECT_BRIDGE', direction: 'to-main', id, action, payload },
      });
    }
    return outbox.find((m) => m.id === id);
  }

  return { sendRpc };
}

test('Bridge: Generates valid SAPISIDHASH, multi-account headers, and batches >50 videos in ADD_TO_PLAYLIST', async () => {
  const requests = [];
  const { sendRpc } = createBridgeSandbox({
    fetchHandler: async (url, opts) => {
      requests.push({ url, headers: opts.headers, body: JSON.parse(opts.body) });
      return { ok: true, json: async () => ({ status: 'STATUS_SUCCEEDED' }) };
    },
  });

  // 120 video IDs -> should chunk into 50 + 50 + 20 = 3 requests
  const videoIds = Array.from({ length: 120 }, (_, i) => `vid_${String(i).padStart(7, '0')}`);
  const reply = await sendRpc(1, 'ADD_TO_PLAYLIST', { playlistId: 'PL_TARGET', videoIds });

  assert.equal(reply.ok, true);
  assert.equal(reply.result.added, 120);
  assert.equal(requests.length, 3);
  assert.equal(requests[0].body.actions.length, 50);
  assert.equal(requests[1].body.actions.length, 50);
  assert.equal(requests[2].body.actions.length, 20);

  // Check multi-account & brand-account headers + SAPISIDHASH
  const hdrs = requests[0].headers;
  assert.match(hdrs.Authorization, /^SAPISIDHASH \d+_[0-9a-f]{40} SAPISID3PHASH \d+_[0-9a-f]{40}$/);
  assert.equal(hdrs['X-Goog-AuthUser'], '2');
  assert.equal(hdrs['X-Goog-PageId'], 'page_id_brand_99');
});

test('Bridge: REMOVE_FROM_PLAYLIST uses setVideoId when available and falls back to ACTION_REMOVE_VIDEO_BY_VIDEO_ID', async () => {
  let capturedBody = null;
  const { sendRpc } = createBridgeSandbox({
    fetchHandler: async (_url, opts) => {
      capturedBody = JSON.parse(opts.body);
      return { ok: true, json: async () => ({ status: 'STATUS_SUCCEEDED' }) };
    },
  });

  const reply = await sendRpc(2, 'REMOVE_FROM_PLAYLIST', {
    playlistId: 'WL',
    items: [
      { videoId: 'dQw4w9WgXcQ', setVideoId: 'SET_ABC_1' },
      { videoId: '9bZkp7q19f0', setVideoId: null },
    ],
  });

  assert.equal(reply.ok, true);
  assert.deepEqual(capturedBody.actions, [
    { action: 'ACTION_REMOVE_VIDEO', setVideoId: 'SET_ABC_1', removedVideoId: 'dQw4w9WgXcQ' },
    { action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID', removedVideoId: '9bZkp7q19f0' },
  ]);
});

test('Bridge: SYNC_SET_VIDEO_IDS updates recycled DOM elements and safely handles circular references', async () => {
  const circularData = { menu: { items: [{ endpoint: { setVideoId: 'FRESH_SVID_2' } }] } };
  circularData.self = circularData; // circular ref test

  const nodeRecycledWithNewId = {
    dataset: { ytmsSetVideoId: 'STALE_OLD_SVID' },
    rawProps: circularData,
  };
  const nodeRecycledWithoutId = {
    dataset: { ytmsSetVideoId: 'STALE_TO_DELETE' },
    data: { videoId: 'non_playlist_card' },
  };

  const { sendRpc } = createBridgeSandbox({
    domNodes: [nodeRecycledWithNewId, nodeRecycledWithoutId],
  });

  const reply = await sendRpc(3, 'SYNC_SET_VIDEO_IDS', {});
  assert.equal(reply.ok, true);
  assert.equal(nodeRecycledWithNewId.dataset.ytmsSetVideoId, 'FRESH_SVID_2');
  assert.equal(nodeRecycledWithoutId.dataset.ytmsSetVideoId, undefined);
});
