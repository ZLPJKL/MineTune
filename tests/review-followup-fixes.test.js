'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function functionSource(text, name) {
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

async function settleWithin(promise, timeoutMs) {
  let timer = null;
  const tracked = Promise.resolve(promise).then(
    (value) => ({ status: 'fulfilled', value }),
    (reason) => ({ status: 'rejected', reason })
  );
  try {
    return await Promise.race([
      tracked,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ status: 'pending' }), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

test('server requestText keeps complete responses and HTTP errors, and rejects an aborted response promptly', { timeout: 3000 }, async () => {
  const source = read('server.js');
  const context = vm.createContext({ URL, Buffer, http, https, setTimeout, clearTimeout });
  vm.runInContext(functionSource(source, 'requestText') + '\nthis.requestText = requestText;', context);
  const server = http.createServer((req, res) => {
    if (req.url === '/ok') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '11' });
      res.end('{"ok":true}');
      return;
    }
    if (req.url === '/error') {
      res.writeHead(503, { 'Content-Type': 'text/plain', 'Content-Length': '20' });
      res.end('upstream unavailable');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '4096' });
    res.write('{"partial":');
    setTimeout(() => res.destroy(), 30);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const baseUrl = 'http://127.0.0.1:' + server.address().port;
    assert.equal(await context.requestText(baseUrl + '/ok', { timeoutMs: 500 }), '{"ok":true}');
    await assert.rejects(context.requestText(baseUrl + '/error', { timeoutMs: 500 }), (error) => {
      assert.equal(error.statusCode, 503);
      assert.equal(error.body, 'upstream unavailable');
      return true;
    });
    const outcome = await settleWithin(context.requestText(baseUrl + '/aborted', { timeoutMs: 1500 }), 1000);
    assert.notEqual(outcome.status, 'pending', 'requestText must not hang after the upstream connection aborts');
    assert.equal(outcome.status, 'rejected');
    assert.match(String(outcome.reason && outcome.reason.message || outcome.reason), /aborted|closed|socket|reset|hang up/i);
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    });
  }
});

test('update fallback timeout remains active while the response body is being read', { timeout: 2000 }, async () => {
  const source = read('server.js');
  assert.doesNotMatch(source, /function fetchWithTimeout\s*\(/);
  assert.match(functionSource(source, 'fetchTextFromCandidates'), /await fetchTextWithTimeout\(candidate\.url/);
  let aborted = false;
  const context = vm.createContext({
    AbortController,
    setTimeout,
    clearTimeout,
    updateError: (code, message) => Object.assign(new Error(message || code), { code }),
    fetch: (url, options) => Promise.resolve({
      ok: true,
      text: () => new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          aborted = true;
          const error = new Error('The operation was aborted');
          error.name = 'AbortError';
          reject(error);
        }, { once: true });
      }),
    }),
  });
  vm.runInContext(functionSource(source, 'fetchTextWithTimeout') + '\nthis.fetchTextWithTimeout = fetchTextWithTimeout;', context);
  const outcome = await settleWithin(
    context.fetchTextWithTimeout('https://example.invalid/latest.yml', {}, 40),
    500
  );
  assert.notEqual(outcome.status, 'pending', 'body reads must stay under the update request timeout');
  assert.equal(outcome.status, 'rejected');
  assert.match(String(outcome.reason && outcome.reason.message || outcome.reason), /abort/i);
  assert.equal(aborted, true);
});

test('built-in playlist deletion confirms in-app and waits for the answer before deleting', { timeout: 2000 }, async () => {
  const source = read('public/js/modules/06-lyrics/00-built-in-playlists.js');
  assert.doesNotMatch(source, /window\.confirm\s*\(/);
  const deletionSource = functionSource(source, 'deleteBuiltInPlaylist');
  assert.match(deletionSource, /await confirmBuiltInPlaylistDeletion\(currentName\)/);
  assert.match(functionSource(source, 'confirmBuiltInPlaylistDeletion'), /promptBuiltInPlaylistDecision\(/);
  assert.match(functionSource(source, 'promptBuiltInPlaylistDecision'), /openGsapModal\(mask\)/);
  const promptBuilder = functionSource(source, 'ensureBuiltInPlaylistDecisionPrompt');
  assert.match(promptBuilder, /role="alertdialog"/);
  assert.match(promptBuilder, /e\.key === 'Escape'/);
  assert.match(promptBuilder, /e\.key === 'Tab'/);

  const state = { calls: 0, resolveDecision: null };
  const context = vm.createContext({
    state,
    window: {
      desktopWindow: {
        deleteBuiltInPlaylist: async (id) => {
          state.calls += 1;
          state.deletedId = id;
          return { ok: true };
        },
      },
    },
    confirmBuiltInPlaylistDeletion: () => {
      state.confirmCalls = (state.confirmCalls || 0) + 1;
      return new Promise((resolve) => { state.resolveDecision = resolve; });
    },
    playlistPanelDetailState: { key: '' },
    applyBuiltInPlaylistSnapshot: () => {},
    showToast: () => {},
  });
  vm.runInContext(deletionSource + '\nthis.deleteBuiltInPlaylist = deleteBuiltInPlaylist;', context);

  const cancelled = context.deleteBuiltInPlaylist('playlist-id', 'Test playlist');
  assert.equal(state.confirmCalls, 1);
  assert.equal(state.calls, 0, 'delete IPC must wait for the in-app confirmation');
  state.resolveDecision(false);
  assert.equal(await cancelled, false);
  assert.equal(state.calls, 0);

  const confirmed = context.deleteBuiltInPlaylist('playlist-id', 'Test playlist');
  assert.equal(state.confirmCalls, 2);
  state.resolveDecision(true);
  assert.equal(await confirmed, true);
  assert.equal(state.calls, 1);
  assert.equal(state.deletedId, 'playlist-id');
});

test('installer reference page lists the current three supported platforms', () => {
  // The custom page is disabled with !if 0 today; keep its copy from going
  // stale so re-enabling it cannot bring the removed provider back.
  const installer = read('build/installer.nsh');
  assert.match(installer, /沉浸式桌面音乐播放器 · 网易云 \/ QQ \/ 酷狗/);
  assert.doesNotMatch(installer, /沉浸式桌面音乐播放器 · 网易云 \/ QQ \/ 汽水/);
});
