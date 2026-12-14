'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-api-auth-'));
process.env.PORT = '0';
process.env.HOST = '127.0.0.1';
process.env.COOKIE_FILE = path.join(tempDir, '.cookie');
process.env.QQ_COOKIE_FILE = path.join(tempDir, '.qq-cookie');
process.env.KUGOU_COOKIE_FILE = path.join(tempDir, '.kugou-cookie');
process.env.QISHUI_COOKIE_FILE = path.join(tempDir, '.qishui-cookie');
process.env.QISHUI_TOKEN_FILE = path.join(tempDir, '.qishui-token');
process.env.QISHUI_QR_CONFIG_FILE = path.join(tempDir, '.qishui-qr-login.json');
process.env.MINETUNE_BEAT_CACHE_DIR = path.join(tempDir, 'beatmaps');
process.env.MINETUNE_LISTEN_SYNC_FILE = path.join(tempDir, 'listen-sync.json');
process.env.CUEFIELD_FEEDBACK_FILE = path.join(tempDir, 'cuefield-feedback.jsonl');

const server = require('../server.js');
let baseUrl = '';

test.before(async () => {
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

test.after(() => new Promise((resolve) => {
  server.close(() => {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) { }
    resolve();
  });
}));

test('public version endpoint stays reachable without auth', async () => {
  const response = await fetch(baseUrl + '/api/app/version');
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(typeof payload.version, 'string');
  assert.equal(response.headers.get('access-control-allow-origin'), null);
});

test('protected API rejects missing token and accepts the per-run token', async () => {
  const missing = await fetch(baseUrl + '/api/platform/capabilities');
  assert.equal(missing.status, 401);
  assert.deepEqual(await missing.json(), { ok: false, error: 'UNAUTHORIZED' });

  const authorized = await fetch(baseUrl + '/api/platform/capabilities', {
    headers: { 'X-MineTune-Token': server.apiToken },
  });
  assert.equal(authorized.status, 200);
  assert.equal(typeof (await authorized.json()).netease, 'object');
});

test('the HTML response sets an HttpOnly strict same-site API cookie', async () => {
  const response = await fetch(baseUrl + '/');
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie') || '';
  assert.match(cookie, /minetune_api=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\//);
});

test('API requests from a foreign origin are refused even with a token', async () => {
  const response = await fetch(baseUrl + '/api/platform/capabilities', {
    headers: {
      'X-MineTune-Token': server.apiToken,
      Origin: 'https://evil.example',
    },
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { ok: false, error: 'ORIGIN_NOT_ALLOWED' });
});

function apiCookieFromResponse(response) {
  const values = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie') || ''];
  return values.map((value) => String(value || '').split(';')[0]).filter(Boolean).join('; ');
}

test('cookie-authenticated writes require the app origin, while header tokens remain usable', async () => {
  const page = await fetch(baseUrl + '/');
  const cookie = apiCookieFromResponse(page);
  assert.match(cookie, /^minetune_api=/);

  const blocked = await fetch(baseUrl + '/api/__write_probe', {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(blocked.status, 403);
  assert.deepEqual(await blocked.json(), { ok: false, error: 'WRITE_ORIGIN_REQUIRED' });

  const allowed = await fetch(baseUrl + '/api/__write_probe', {
    method: 'POST',
    headers: { Cookie: cookie, Origin: baseUrl, 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(allowed.status, 404, 'an allowed-origin cookie write reaches route dispatch');

  const tokenWrite = await fetch(baseUrl + '/api/__write_probe', {
    method: 'POST',
    headers: { 'X-MineTune-Token': server.apiToken, 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(tokenWrite.status, 404, 'non-browser callers may authenticate writes with the API token');
});

test('state-changing endpoints refuse GET requests', async () => {
  for (const route of ['/api/song/like?id=fixture', '/api/login/cookie', '/api/qq/login/cookie']) {
    const response = await fetch(baseUrl + route, {
      headers: { 'X-MineTune-Token': server.apiToken },
    });
    assert.equal(response.status, 405, route);
    assert.deepEqual(await response.json(), { ok: false, error: 'METHOD_NOT_ALLOWED' });
  }
});

test('oversized request bodies return 413 before route dispatch', async () => {
  const response = await fetch(baseUrl + '/api/__write_probe', {
    method: 'POST',
    headers: { 'X-MineTune-Token': server.apiToken, 'Content-Type': 'application/json' },
    body: Buffer.alloc(8 * 1024 * 1024 + 1, 0x61),
  });
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { ok: false, error: 'REQUEST_BODY_TOO_LARGE' });
});
