'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function namedFunctionSource(text, name) {
  const declaration = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(text);
  if (!declaration) return '';
  const bodyStart = text.indexOf('{', declaration.index + declaration[0].length);
  if (bodyStart < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = bodyStart; index < text.length; index += 1) {
    const character = text[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'" || character === '`') {
      quote = character;
      continue;
    }
    if (character === '{') depth += 1;
    if (character === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(declaration.index, index + 1);
    }
  }
  return '';
}

function lyricEditorContext(functionName, currentSong, initialMap) {
  const source = read('public/js/modules/05-playback/06-track-detail-lyrics-actions.js');
  const state = {
    currentSong,
    customLyricModalTarget: { song: { key: 'A', name: 'Song A' }, key: 'A' },
    customLyricMap: initialMap || {},
    customLyricPrefs: {},
    inputValue: 'edited lyrics for A',
    appliedKeys: [],
    restored: 0,
  };
  const context = vm.createContext({
    state,
    customLyricModalTarget: state.customLyricModalTarget,
    currentLyricSong: () => state.currentSong,
    songCustomLyricKey: (song) => song && song.key,
    customLyricMap: state.customLyricMap,
    customLyricPrefs: state.customLyricPrefs,
    document: { getElementById: () => ({ value: state.inputValue }) },
    parseCustomLyricText: () => [{ text: 'edited lyrics for A' }],
    saveCustomLyricMap: () => true,
    saveCustomLyricPrefs: () => {},
    applyCustomLyricState: (song) => state.appliedKeys.push(song && song.key),
    applyOriginalLyricsState: () => { state.restored += 1; },
    setCustomLyricStatus: () => {},
    showToast: () => {},
    setTimeout: () => 0,
    closeCustomLyricModal: () => {},
  });
  vm.runInContext(namedFunctionSource(source, functionName) + `\nthis.runTest = ${functionName};`, context);
  return { context, state, source };
}

test('custom lyric save stays bound to the song that opened the editor', async () => {
  const { context, state, source } = lyricEditorContext('saveCustomLyricForCurrent', { key: 'B', name: 'Song B' });
  assert.match(namedFunctionSource(source, 'openCustomLyricModal'), /customLyricModalTarget = key \? \{ song: cloneSong\(song\), key: key \}/);
  context.runTest();
  assert.equal(state.customLyricMap.A.text, 'edited lyrics for A');
  assert.equal(state.customLyricMap.B, undefined);
  assert.equal(state.customLyricPrefs.A, 'custom');
  assert.deepEqual(Array.from(state.appliedKeys), [], 'saving A must not apply A lyrics while B is playing');
});

test('custom lyric delete stays bound to the edited song and never deletes the new track', async () => {
  const { context, state } = lyricEditorContext('deleteCustomLyricForCurrent', { key: 'B', name: 'Song B' }, {
    A: { text: 'old A' },
    B: { text: 'old B' },
  });
  context.runTest();
  assert.equal(state.customLyricMap.A, undefined);
  assert.equal(state.customLyricMap.B.text, 'old B');
  assert.equal(state.restored, 0);
});

function nextTrackHarness(hydrationImpl) {
  const source = read('public/js/modules/05-playback/14-player-controls.js');
  const calls = [];
  const context = vm.createContext({
    playQueue: [{ key: 'a' }, { key: 'b' }],
    currentIdx: 1,
    playMode: 'loop',
    trackSwitchToken: 5,
    playToggleBusy: false,
    queueHydrationState: null,
    queueItemKey: (song) => song && song.key,
    hydratePlaylistQueueNextPage: hydrationImpl,
    playQueueAt: (index, opts) => { calls.push({ index, opts }); return Promise.resolve(true); },
    showToast: () => {},
    forcePlaybackControlsInteractive: () => {},
  });
  context.queueHydrationState = { queueRef: context.playQueue, active: true, loading: false, token: 9, error: '' };
  vm.runInContext(namedFunctionSource(source, 'nextTrack') + '\nthis.nextTrack = nextTrack;', context);
  return { context, calls };
}

test('a queue-tail load that finishes after a track change cannot hijack playback', async () => {
  let resolveHydration;
  const harness = nextTrackHarness(() => new Promise((resolve) => { resolveHydration = resolve; }));
  harness.context.nextTrack(true);
  harness.context.currentIdx = 0;
  harness.context.trackSwitchToken += 1;
  resolveHydration(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.calls.length, 0);
  assert.equal(harness.context.currentIdx, 0);
});

test('a current queue-tail load still advances and plays the appended track', async () => {
  const harness = nextTrackHarness(async (reason) => {
    assert.equal(reason, 'queue-tail');
    harness.context.playQueue.push({ key: 'c' });
    return true;
  });
  harness.context.nextTrack(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.calls.length, 1);
  assert.equal(harness.calls[0].index, 2);
  assert.equal(harness.context.currentIdx, 2);
});

test('scoped autosave carries every pending slider key and the manual shelf-angle flag', () => {
  const source = read('public/js/modules/02-visual/04-visual-settings-persistence.js');
  const context = vm.createContext({
    CURRENT_FX_AUTOSAVE_SCHEMA: 1,
    VISUAL_PRESET_SCHEMA: 1,
    DESKTOP_LYRICS_LOCK_MIGRATION: 'locked-by-default-v1',
    DESKTOP_LYRICS_KARAOKE_MIGRATION: 'karaoke-v1',
    base: { lyricContextOpacity: 0.5, lyricTranslationGap: 0.9, unrelated: 1 },
    readCurrentFxAutosaveStorageRaw: () => context.base,
    plainCurrentFxAutosavePayload: (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : null,
  });
  vm.runInContext(
    namedFunctionSource(source, 'currentFxAutosaveTouchedKeys') + '\n'
    + namedFunctionSource(source, 'scopeCurrentFxAutosavePayload') + '\n'
    + 'this.touched = currentFxAutosaveTouchedKeys; this.scope = scopeCurrentFxAutosavePayload;',
    context,
  );
  assert.deepEqual(Array.from(context.touched('shelfAngleY', { shelfAngleY: 12, shelfAngleYManual: true })), ['shelfAngleY', 'shelfAngleYManual']);
  const payload = {
    lyricContextOpacity: 0.8,
    lyricTranslationGap: 1.3,
    unrelated: 2,
    currentAutosaveSchema: 1,
    autosavedAt: 100,
    autosaveReason: 'lyricTranslationGap',
  };
  const scoped = context.scope(payload, { user: true, reason: 'lyricTranslationGap', pendingReasons: ['lyricContextOpacity', 'lyricTranslationGap'] });
  assert.equal(scoped.lyricContextOpacity, 0.8);
  assert.equal(scoped.lyricTranslationGap, 1.3);
  assert.equal(scoped.unrelated, 1);
  const schedule = namedFunctionSource(source, 'scheduleLyricLayoutSave');
  assert.match(schedule, /lyricLayoutSaveReasons\.push\(String\(opts\.reason\)\)/);
  const save = namedFunctionSource(source, 'saveLyricLayout');
  assert.match(save, /takePendingLyricLayoutSaveState\(\)/);
  assert.match(save, /opts\.pendingReasons = carriedReasons/);
});

test('experimental visual switches and shelf-angle flag are included in autosave read/write payloads', () => {
  const source = read('public/js/modules/02-visual/04-visual-settings-persistence.js');
  const readLayout = namedFunctionSource(source, 'readSavedLyricLayout');
  const saveLayout = namedFunctionSource(source, 'saveLyricLayout');
  for (const key of ['lyricLiveViewportFit', 'lyricContextHighQuality', 'lyricBackdropAdapt', 'coverBackdropAdapt']) {
    assert.match(readLayout, new RegExp(`${key}: raw\\.${key} !== false`));
    assert.match(saveLayout, new RegExp(`${key}: fx\\.${key} !== false`));
  }
});

test('manual source switch stays in the original shuffle slot so failed attempts can roll back', () => {
  const source = read('public/js/modules/05-playback/07-search.js');
  const fn = namedFunctionSource(source, 'switchCurrentSongSource');
  const callAt = fn.indexOf('playQueueAt(targetIndex');
  assert.ok(callAt > 0);
  const options = fn.slice(callAt, fn.indexOf('});', callAt));
  assert.match(options, /skipShuffleOrder: true/);
});

test('built-in playlist name prompts do not depend on unsupported window.prompt', () => {
  const source = read('public/js/modules/06-lyrics/00-built-in-playlists.js');
  assert.doesNotMatch(source, /window\.prompt\(/);
  assert.match(namedFunctionSource(source, 'promptCreateBuiltInPlaylist'), /await promptBuiltInPlaylistName\(/);
  assert.match(namedFunctionSource(source, 'renameBuiltInPlaylist'), /await promptBuiltInPlaylistName\(/);
  assert.doesNotMatch(read('public/js/modules/07-fx/00-preset-archive-data.js'), /window\.prompt\(/);
});

test('removing one track from a large built-in playlist does not close later pages', async () => {
  const source = read('public/js/modules/06-lyrics/00-built-in-playlists.js');
  const tracks = Array.from({ length: 48 }, (_, index) => ({ id: 'track-' + index }));
  const state = {
    playlistPanelDetailState: {
      key: 'minetune:test',
      tracks,
      total: 200,
      nextOffset: 48,
      hasMore: true,
      playlist: { id: 'test', trackCount: 200 },
    },
  };
  const context = vm.createContext({
    state,
    playlistPanelDetailState: state.playlistPanelDetailState,
    window: { desktopWindow: { removeBuiltInPlaylistTrack: async () => ({ ok: true, playlist: { trackCount: 199 } }) } },
    builtInPlaylistApiAvailable: () => true,
    builtInPlaylistErrorMessage: () => '',
    applyBuiltInPlaylistSnapshot: () => {},
    showToast: () => {},
  });
  vm.runInContext(namedFunctionSource(source, 'removeTrackFromBuiltInPlaylist') + '\nthis.removeTrack = removeTrackFromBuiltInPlaylist;', context);
  const ok = await context.removeTrack('test', 3);
  assert.equal(ok, true);
  assert.equal(state.playlistPanelDetailState.tracks.length, 47);
  assert.equal(state.playlistPanelDetailState.total, 199);
  assert.equal(state.playlistPanelDetailState.nextOffset, 47);
  assert.equal(state.playlistPanelDetailState.hasMore, true);
});

test('home random playback ignores a late result after a user playback change', () => {
  const source = read('public/js/modules/05-playback/03a-home-dashboard.js');
  const fn = namedFunctionSource(source, 'playHomeRandomSong');
  assert.match(fn, /var switchTokenBefore = typeof trackSwitchToken !== 'undefined' \? trackSwitchToken : 0/);
  assert.match(fn, /homeRandomRequestSeq/);
  assert.match(fn, /trackSwitchToken !== switchTokenBefore/);
});

test('account logout refreshes panels and the Netease path keeps built-in playlists', () => {
  const logout = read('public/js/modules/08-account/04-user-modal-logout.js');
  assert.match(namedFunctionSource(logout, 'refreshUiAfterProviderLogout'), /rebuildUserPlaylistsFromCatalog/);
  for (const reason of ['logout-all-reset', 'qq-logout', 'kugou-logout', 'netease-logout']) {
    assert.match(logout, new RegExp(`refreshUiAfterProviderLogout\\('${reason}'\\)`));
  }
  assert.doesNotMatch(logout, /userPlaylists = qqPlaylists\.concat\(kugouPlaylists/);
  assert.match(logout, /requestAccountLogout\('\/api\/kugou\/logout'\)/);
  const detail = read('public/js/modules/06-lyrics/02-playlist-detail.js');
  assert.match(detail, /function clearPlaylistPanelDetailForSessionChange\(\)/);
});

test('manual Netease cookie failure keeps its error text after busy state is cleared', () => {
  const source = read('public/js/modules/08-account/03-login-modal-flows.js');
  const fn = namedFunctionSource(source, 'updateLoginProviderUi');
  assert.match(fn, /function updateLoginProviderUi\(preserveStatus\)/);
  assert.match(fn, /if \(st && !preserveStatus\)/);
  assert.match(source, /updateLoginProviderUi\(true\);/);
});

test('hotkey dialog consumes Escape before later document listeners', () => {
  const source = read('public/js/modules/07-fx/06-hotkeys.js');
  assert.ok((source.match(/e\.stopImmediatePropagation\(\)/g) || []).length >= 2);
  assert.match(source, /function trapHotkeyModalTab\(/);
  assert.match(source, /focusHotkeyControl\(selectedTab \|\| modal\.querySelector\('\[data-hotkey-close\]'\)\)/);
  const shortcuts = read('public/js/modules/10-shell/01-viewport-resize-shortcuts.js');
  assert.match(shortcuts, /if \(e\.defaultPrevented\) return;\n  if \(isTypingTarget\(e\.target\)\) return;/);
});

test('Netease playlist paging falls back instead of returning a successful empty page when song_detail fails', async () => {
  const server = read('server.js');
  const context = vm.createContext({
    NETEASE_TRACK_STREAM_PAGE_SIZE: 48,
    userCookie: 'fixture-cookie',
    fetchNeteasePlaylistTrackIndex: async () => ({
      trackIds: ['1', '2', '3'],
      playlistMeta: { id: 'playlist', name: 'Fixture', trackCount: 3 },
    }),
    song_detail: async () => { throw new Error('song_detail unavailable'); },
    playlist_track_all: async () => ({
      status: 200,
      body: { songs: [{ id: 1 }, { id: 2 }, { id: 3 }], total: 3 },
    }),
    fetchNeteasePlaylistDetailMeta: async () => ({ playlistMeta: {}, tracks: [] }),
    console,
  });
  vm.runInContext(namedFunctionSource(server, 'fetchNeteasePlaylistTracksPage') + '\nthis.fetchPage = fetchNeteasePlaylistTracksPage;', context);
  const page = await context.fetchPage('playlist', 48, 0);
  assert.equal(page.rawTracks.length, 3);
  assert.equal(page.nextOffset, 3);
  assert.equal(page.hasMore, false);
});

test('Netease lyric keeps a successful lyric_new result when only the legacy fallback fails', () => {
  const server = read('server.js');
  const start = server.indexOf("if (pn === '/api/lyric')");
  const end = server.indexOf("// ---------- 歌曲评论", start);
  const lyricRoute = server.slice(start, end);
  assert.match(lyricRoute, /try \{\s*const r = await lyric\(/);
  assert.match(lyricRoute, /catch \(fallbackError\) \{[\s\S]*if \(!lyricBodyHasPrimary\(body\)\) throw fallbackError;/);
});

test('3D shelf podcast collections with ordinary episodes use a direct podcast playback branch', () => {
  const source = read('public/js/modules/04-shelf/03-content-list-manager.js');
  const start = source.indexOf("contentKind === 'podcast' && !contentSource");
  assert.ok(start > 0);
  const branch = source.slice(start, start + 1400);
  assert.match(branch, /playQueue = podcastSongs/);
  assert.match(branch, /playQueueAt\(podcastIndex/);
});
