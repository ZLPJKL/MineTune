'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const root = path.resolve(__dirname, '..');

function renderer() {
  const saved = new Map();
  const notices = [];
  const context = vm.createContext({
    console: { warn() {} },
    localStorage: { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) },
    document: { getElementById: () => null },
    PROVIDER_VIP_AUDIT_STORE_KEY: 'audit',
    apiJson: async () => { throw new Error('network unavailable'); },
    showToast: value => notices.push(value),
    escHtml: String,
    kugouLoginStatus: { provider: 'kugou', loggedIn: true, userId: 'fixture-kg', vipLevel: 'svip', isVip: true, isSvip: true, membershipVerified: true, playbackReady: true },
    kugouLoginWasLoggedIn: true,
    kugouPlaylists: [], userPlaylists: [],
    playlistCatalogRevision: 0, homeDiscoverState: {}, activeAccountProvider: 'kugou',
  });
  for (const file of ['01-login-modal-utils.js', '02-login-status.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'public/js/modules/08-account', file), 'utf8'), context);
  }
  context.notices = notices;
  return context;
}

test('API timeout remains active while a response body is stalled', async () => {
  const source = fs.readFileSync(path.join(root, 'public/js/modules/05-playback/00-api-quality-output.js'), 'utf8');
  const end = source.indexOf('\nfunction escHtml');
  let fireTimeout;
  let timerCleared = false;
  const context = vm.createContext({
    window: { AbortController }, AbortController,
    setTimeout: callback => { fireTimeout = callback; return 1; },
    clearTimeout: () => { timerCleared = true; },
    fetch: async (_, options) => ({ json: () => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('aborted body')));
    }) }),
  });
  vm.runInContext(source.slice(0, end), context);
  const result = context.apiJson('/api/kugou/song/url', { timeoutMs: 20000 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(timerCleared, false, 'headers alone must not cancel the body deadline');
  fireTimeout();
  await assert.rejects(result, /aborted body/);
  assert.equal(timerCleared, true);
});

test('JSON error responses are also treated as temporary status failures', async () => {
  const ctx = renderer();
  ctx.apiJson = async () => ({ loggedIn: false, error: 'UPSTREAM_TIMEOUT' });
  assert.equal((await ctx.refreshKugouLoginStatus()).stale, true);
});

test('the shared badge retains QQ pending and verified ordinary account states', () => {
  const ctx = renderer();
  assert.match(ctx.providerVipBadge('qq', { loggedIn: true, membershipKnown: false }, '', true), /待同步/);
  const ordinary = ctx.providerVipBadge('qq', { loggedIn: true, membershipKnown: true, playbackKeyReady: true, vipLevel: 'none' }, '', true);
  assert.match(ordinary, /普通/);
  assert.doesNotMatch(ordinary, /待同步/);
});
