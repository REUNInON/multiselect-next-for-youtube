const test = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../core.js');

// Helper to simulate YouTube's InnerTube linked-list playlist move actions
function simulatePlaylistMoves(initialIds, actions) {
  const list = [...initialIds];
  for (const act of actions) {
    const fromIdx = list.indexOf(act.setVideoId);
    assert.notEqual(fromIdx, -1, `setVideoId ${act.setVideoId} must exist in playlist`);
    list.splice(fromIdx, 1);

    if (act.action === 'ACTION_MOVE_VIDEO_BEFORE') {
      const targetIdx = list.indexOf(act.movedSetVideoIdSuccessor);
      assert.notEqual(targetIdx, -1, `successor ${act.movedSetVideoIdSuccessor} must exist`);
      list.splice(targetIdx, 0, act.setVideoId);
    } else if (act.action === 'ACTION_MOVE_VIDEO_AFTER') {
      const targetIdx = list.indexOf(act.movedSetVideoIdPredecessor);
      assert.notEqual(targetIdx, -1, `predecessor ${act.movedSetVideoIdPredecessor} must exist`);
      list.splice(targetIdx + 1, 0, act.setVideoId);
    } else {
      assert.fail(`Unexpected action: ${act.action}`);
    }
  }
  return list;
}

function makeRegistry(items) {
  const orderedKeys = [];
  const cardRegistry = new Map();
  items.forEach((item, i) => {
    const key = `k${i + 1}`;
    orderedKeys.push(key);
    cardRegistry.set(key, { key, ...item });
  });
  return { orderedKeys, cardRegistry };
}

test('parseVideoIdFromHref handles watch, youtu.be, shorts, live, embed, and rejects invalid URLs', () => {
  assert.equal(CORE.parseVideoIdFromHref('/watch?v=dQw4w9WgXcQ&list=WL&index=2'), 'dQw4w9WgXcQ');
  assert.equal(CORE.parseVideoIdFromHref('https://youtu.be/dQw4w9WgXcQ?si=12345'), 'dQw4w9WgXcQ');
  assert.equal(CORE.parseVideoIdFromHref('/shorts/abc_123-XYZ'), 'abc_123-XYZ');
  assert.equal(CORE.parseVideoIdFromHref('https://www.youtube.com/live/abc_123-XYZ?feature=share'), 'abc_123-XYZ');
  assert.equal(CORE.parseVideoIdFromHref('https://www.youtube-nocookie.com/embed/abc_123-XYZ'), 'abc_123-XYZ');
  assert.equal(CORE.parseVideoIdFromHref('/playlist?list=PL1234567890'), null);
  assert.equal(CORE.parseVideoIdFromHref('/watch?v=too_short'), null);
  assert.equal(CORE.parseVideoIdFromHref('https://example.com/watch?v=dQw4w9WgXcQ'), null);
});

test('parseDurationToSeconds parses timestamps accurately and returns null for non-timestamps', () => {
  assert.equal(CORE.parseDurationToSeconds('0:00'), 0);
  assert.equal(CORE.parseDurationToSeconds('0:45'), 45);
  assert.equal(CORE.parseDurationToSeconds('  12:34 \n '), 754);
  assert.equal(CORE.parseDurationToSeconds('1:02:03'), 3723);
  assert.equal(CORE.parseDurationToSeconds('105:20'), 6320);

  // Badges that are NOT durations must return null (not 0!)
  assert.equal(CORE.parseDurationToSeconds(''), null);
  assert.equal(CORE.parseDurationToSeconds('LIVE'), null);
  assert.equal(CORE.parseDurationToSeconds('CANLI'), null);
  assert.equal(CORE.parseDurationToSeconds('SHORTS'), null);
  assert.equal(CORE.parseDurationToSeconds('4K'), null);
  assert.equal(CORE.parseDurationToSeconds('12:99'), null);
});

test('parseFilterDurationInput accepts dot/comma decimals and mm:ss / hh:mm:ss', () => {
  assert.deepEqual(CORE.parseFilterDurationInput(''), { empty: true, valid: true, seconds: null });
  assert.deepEqual(CORE.parseFilterDurationInput('0'), { empty: false, valid: true, seconds: 0 });
  assert.deepEqual(CORE.parseFilterDurationInput('2.5'), { empty: false, valid: true, seconds: 150 });
  assert.deepEqual(CORE.parseFilterDurationInput('2,5'), { empty: false, valid: true, seconds: 150 });
  assert.deepEqual(CORE.parseFilterDurationInput('2:30'), { empty: false, valid: true, seconds: 150 });
  assert.deepEqual(CORE.parseFilterDurationInput('1:00:00'), { empty: false, valid: true, seconds: 3600 });

  assert.equal(CORE.parseFilterDurationInput('-5').valid, false);
  assert.equal(CORE.parseFilterDurationInput('abc').valid, false);
  assert.equal(CORE.parseFilterDurationInput('2:99').valid, false);
});

test('Filters: title, channel, Turkish İ/ı normalization, duration bounds, RegEx, and all 4 selection modes', () => {
  const { orderedKeys, cardRegistry } = makeRegistry([
    { videoId: 'vid00000001', title: 'İSTANBUL Gezi Rehberi\n  2026', channel: 'Gezgin IŞIK', durationSec: 600 },
    { videoId: 'vid00000002', title: 'TypeScript Tutorial (Official)', channel: 'Fireship', durationSec: 100 },
    { videoId: 'vid00000003', title: 'Lo-Fi Chill Remix Live Stream', channel: 'Lofi Girl', durationSec: null }, // LIVE
    { videoId: 'vid00000004', title: '10 Hour Coding Music Mix', channel: 'Fireship', durationSec: 36000 },
    { videoId: 'vid00000005', title: 'Quick 30s CSS Tip', channel: 'Fireship', durationSec: 30 },
  ]);

  // 1. Turkish İ/i and I/ı case-insensitive search + collapsed newlines
  const trFilter = CORE.compileFilter({ titleQuery: 'istanbul gezi rehberi 2026', channelQuery: 'ışık' });
  assert.equal(trFilter.ok, true);
  const resTr = CORE.applyFilterToSelection({
    orderedKeys,
    cardRegistry,
    currentSelectedKeys: new Set(),
    filter: trFilter.filter,
    mode: 'replace',
  });
  assert.deepEqual([...resTr.nextSelected], ['k1']);

  // 2. Duration filter excludes unknown/LIVE duration (null) and respects min/max
  const durFilter = CORE.compileFilter({ minInput: '0,5', maxInput: '10:00' }); // 30s to 600s
  assert.equal(durFilter.ok, true);
  const resDur = CORE.applyFilterToSelection({
    orderedKeys,
    cardRegistry,
    currentSelectedKeys: new Set(),
    filter: durFilter.filter,
    mode: 'replace',
  });
  // Matches k1 (600s), k2 (100s), k5 (30s). Excludes k3 (null LIVE) and k4 (36000s).
  assert.deepEqual([...resDur.nextSelected], ['k1', 'k2', 'k5']);

  // 3. Intersect mode ("Filter within current selection")
  const chanFilter = CORE.compileFilter({ channelQuery: 'fireship' });
  const resIntersect = CORE.applyFilterToSelection({
    orderedKeys,
    cardRegistry,
    currentSelectedKeys: resDur.nextSelected, // ['k1', 'k2', 'k5']
    filter: chanFilter.filter,
    mode: 'intersect',
  });
  assert.deepEqual([...resIntersect.nextSelected], ['k2', 'k5']);

  // 4. Add mode
  const liveRegexFilter = CORE.compileFilter({ titleQuery: '\\bLive\\b', useRegex: true });
  assert.equal(liveRegexFilter.ok, true);
  const resAdd = CORE.applyFilterToSelection({
    orderedKeys,
    cardRegistry,
    currentSelectedKeys: resIntersect.nextSelected, // ['k2', 'k5']
    filter: liveRegexFilter.filter,
    mode: 'add',
  });
  assert.deepEqual([...resAdd.nextSelected], ['k2', 'k5', 'k3']);

  // 5. Remove mode
  const shortFilter = CORE.compileFilter({ maxInput: '1' }); // <= 60s -> k5
  const resRemove = CORE.applyFilterToSelection({
    orderedKeys,
    cardRegistry,
    currentSelectedKeys: resAdd.nextSelected,
    filter: shortFilter.filter,
    mode: 'remove',
  });
  assert.deepEqual([...resRemove.nextSelected], ['k2', 'k3']);

  // 6. Validation errors: invalid regex & min > max
  const badRegex = CORE.compileFilter({ titleQuery: '[unclosed', useRegex: true });
  assert.equal(badRegex.ok, false);
  assert.equal(badRegex.errorKey, 'toastInvalidRegex');

  const minGtMax = CORE.compileFilter({ minInput: '10', maxInput: '5' });
  assert.equal(minGtMax.ok, false);
  assert.equal(minGtMax.errorKey, 'toastMinGreaterThanMax');
});

test('buildMoveVideoActions preserves exact relative order for Top and Bottom across all edge cases', () => {
  const items = ['A', 'B', 'C', 'D', 'E'].map((id) => ({ setVideoId: id }));

  // Move middle items [C, E] to top -> [C, E, A, B, D]
  const actTopMid = CORE.buildMoveVideoActions(items, ['C', 'E'], 'top');
  assert.deepEqual(simulatePlaylistMoves(['A', 'B', 'C', 'D', 'E'], actTopMid), ['C', 'E', 'A', 'B', 'D']);

  // Move items INCLUDING first item [A, C, E] to top -> [A, C, E, B, D]
  const actTopWithFirst = CORE.buildMoveVideoActions(items, ['A', 'C', 'E'], 'top');
  assert.deepEqual(simulatePlaylistMoves(['A', 'B', 'C', 'D', 'E'], actTopWithFirst), ['A', 'C', 'E', 'B', 'D']);

  // Move middle items [B, D] to bottom -> [A, C, E, B, D]
  const actBotMid = CORE.buildMoveVideoActions(items, ['B', 'D'], 'bottom');
  assert.deepEqual(simulatePlaylistMoves(['A', 'B', 'C', 'D', 'E'], actBotMid), ['A', 'C', 'E', 'B', 'D']);

  // Move items INCLUDING last item [A, C, E] to bottom -> [B, D, A, C, E]
  const actBotWithLast = CORE.buildMoveVideoActions(items, ['A', 'C', 'E'], 'bottom');
  assert.deepEqual(simulatePlaylistMoves(['A', 'B', 'C', 'D', 'E'], actBotWithLast), ['B', 'D', 'A', 'C', 'E']);

  // Already at top / already at bottom / all selected -> 0 redundant API calls
  assert.deepEqual(CORE.buildMoveVideoActions(items, ['A', 'B'], 'top'), []);
  assert.deepEqual(CORE.buildMoveVideoActions(items, ['D', 'E'], 'bottom'), []);
  assert.deepEqual(CORE.buildMoveVideoActions(items, ['A', 'B', 'C', 'D', 'E'], 'top'), []);
});

test('findDuplicateKeys selects extra occurrences while keeping first (or last)', () => {
  const { orderedKeys, cardRegistry } = makeRegistry([
    { videoId: 'aaaaaaaaaaa' },
    { videoId: 'bbbbbbbbbbb' },
    { videoId: 'aaaaaaaaaaa' },
    { videoId: 'ccccccccccc' },
    { videoId: 'aaaaaaaaaaa' },
    { videoId: 'bbbbbbbbbbb' },
  ]);

  assert.deepEqual(CORE.findDuplicateKeys(orderedKeys, cardRegistry, 'first'), ['k3', 'k5', 'k6']);
  assert.deepEqual(CORE.findDuplicateKeys(orderedKeys, cardRegistry, 'last'), ['k1', 'k2', 'k3']);
});

test('extractVideoIdsFromText parses URLs, JSON, CSV round-trip, and never false-matches 11-char title words', () => {
  // Prose with 11-character words ("Programming", "Masterclass", "Compilation" are all 11 chars!)
  const prose = `
    1. Programming Masterclass: https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s
    2. Best Compilation 2026 - youtu.be/9bZkp7q19f0.
    3. Shorts clip: https://youtube.com/shorts/J---aiyznGQ?feature=share
  `;
  assert.deepEqual(CORE.extractVideoIdsFromText(prose), [
    'dQw4w9WgXcQ',
    '9bZkp7q19f0',
    'J---aiyznGQ',
  ]);

  // CSV export round-trip (with UTF-8 BOM and 11-character words in title/channel)
  const csv = CORE.formatCsv([
    { videoId: 'dQw4w9WgXcQ', title: 'Programming Masterclass', channel: 'Documentary', durationText: '12:34' },
    { videoId: '9bZkp7q19f0', title: 'İstanbul & München "Live"', channel: 'Fireship', durationText: '3:45' },
  ]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.deepEqual(CORE.extractVideoIdsFromText(csv), ['dQw4w9WgXcQ', '9bZkp7q19f0']);

  // JSON export round-trip
  const json = JSON.stringify([
    { videoId: 'dQw4w9WgXcQ', title: 'Programming' },
    { url: 'https://www.youtube.com/watch?v=3JZ_D3ELwOQ' },
  ]);
  assert.deepEqual(CORE.extractVideoIdsFromText(json), ['dQw4w9WgXcQ', '3JZ_D3ELwOQ']);

  // Standalone raw IDs
  assert.deepEqual(CORE.extractVideoIdsFromText('dQw4w9WgXcQ\n9bZkp7q19f0, dQw4w9WgXcQ'), [
    'dQw4w9WgXcQ',
    '9bZkp7q19f0',
  ]);
});

test('getPlaylistContext distinguishes editable playlists (WL, PL*), watch playlist panel, read-only (LL, RD*, UU*) and non-playlists', () => {
  assert.deepEqual(CORE.getPlaylistContext('/playlist', '?list=WL'), {
    playlistId: 'WL',
    isPlaylist: true,
    isPlaylistPage: true,
    isWatchPlaylist: false,
    isEditablePlaylist: true,
  });
  assert.deepEqual(CORE.getPlaylistContext('/playlist', '?list=PL12345abc'), {
    playlistId: 'PL12345abc',
    isPlaylist: true,
    isPlaylistPage: true,
    isWatchPlaylist: false,
    isEditablePlaylist: true,
  });
  assert.deepEqual(CORE.getPlaylistContext('/watch', '?v=dQw4w9WgXcQ&list=PL12345abc'), {
    playlistId: 'PL12345abc',
    isPlaylist: true,
    isPlaylistPage: false,
    isWatchPlaylist: true,
    isEditablePlaylist: true,
  });
  assert.deepEqual(CORE.getPlaylistContext('/watch', '?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ'), {
    playlistId: 'RDdQw4w9WgXcQ',
    isPlaylist: true,
    isPlaylistPage: false,
    isWatchPlaylist: true,
    isEditablePlaylist: false,
  });
  assert.deepEqual(CORE.getPlaylistContext('/playlist', '?list=LL'), {
    playlistId: 'LL',
    isPlaylist: true,
    isPlaylistPage: true,
    isWatchPlaylist: false,
    isEditablePlaylist: false,
  });
  assert.deepEqual(CORE.getPlaylistContext('/playlist', '?list=RDdQw4w9WgXcQ'), {
    playlistId: 'RDdQw4w9WgXcQ',
    isPlaylist: true,
    isPlaylistPage: true,
    isWatchPlaylist: false,
    isEditablePlaylist: false,
  });
  assert.deepEqual(CORE.getPlaylistContext('/results', '?search_query=test'), {
    playlistId: null,
    isPlaylist: false,
    isPlaylistPage: false,
    isWatchPlaylist: false,
    isEditablePlaylist: false,
  });
});
