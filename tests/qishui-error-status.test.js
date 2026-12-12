'use strict';
// Regression tests for the Qishui provider error contract:
//  - incomplete write payloads are caller errors (400), not server crashes (500)
//  - a missing login is reported as 401
//  - QR login outside the Electron runtime degrades to 503 with a coded error
//  - a failed QR attempt must not leave the bridge stuck in "pending"
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-qishui-status-'));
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
const { createQishuiQrLoginBridge } = require('../qishui-qr-login.js');

let baseUrl = '';

test.before(async () => {
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

test.after(() => new Promise((resolve) => {
  server.close(() => {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) {}
    resolve();
  });
}));

async function postJson(route, body) {
  const response = await fetch(baseUrl + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-MineTune-Token': server.apiToken },
    body: JSON.stringify(body || {}),
  });
  let payload = null;
  try { payload = await response.json(); } catch (_) {}
  return { status: response.status, payload };
}

test('qishui write endpoints answer incomplete payloads with 400 instead of 500', async () => {
  const routes = [
    '/api/qishui/song/like',
    '/api/qishui/playlist/collect',
    '/api/qishui/playlist/add-song',
    '/api/qishui/album/collect',
  ];
  for (const route of routes) {
    const { status, payload } = await postJson(route, {});
    assert.equal(status, 400, route + ' must treat a missing id as a caller error');
    assert.match(String(payload && payload.error || ''), /^Missing Qishui /, route + ' keeps a readable reason');
  }
  const comment = await postJson('/api/qishui/song/comments', {});
  assert.equal(comment.status, 400, 'comment post without a track id is a caller error');
  assert.match(String(comment.payload && comment.payload.error || ''), /^Missing Qishui /);
});

test('qishui write endpoints report a missing login as 401', async () => {
  const { status, payload } = await postJson('/api/qishui/song/like', { song: { id: '123' } });
  assert.equal(status, 401, 'a complete payload without a session must not look like a server fault');
  assert.equal(payload && payload.error, 'QISHUI_COOKIE_REQUIRED');
});

test('qishui QR login outside Electron fails as 503 with a coded error', async (t) => {
  if (process.versions.electron) return t.skip('plain node only: Electron exposes the real runtime');
  const { status, payload } = await postJson('/api/qishui/login/qrcode', {});
  assert.equal(status, 503, 'a missing desktop runtime is an unavailability, not a server crash');
  assert.equal(payload && payload.error, 'QISHUI_QR_ELECTRON_REQUIRED');
  assert.equal(payload && payload.electronRequired, true);
  assert.doesNotMatch(String(payload && payload.message || ''), /isReady|Cannot read properties/);
});

test('a failed QR attempt clears the pending flag and keeps a valid session visible', async () => {
  const failingAuth = {
    configure() {},
    async getQrCode() {
      const error = new Error('qr backend exploded');
      error.code = 'QISHUI_QR_CREATE_FAILED';
      throw error;
    },
    async checkQrConnect() { return { data: {} }; },
    async clear() {},
  };
  const bridge = createQishuiQrLoginBridge({
    auth: failingAuth,
    configFile: path.join(tempDir, 'qr-bridge.json'),
    initialConfig: { cookie: 'sessionid=abc123; sid_tt=def456' },
  });
  await assert.rejects(bridge.createQrCode());
  const status = bridge.getStatus();
  assert.equal(status.qrPending, false, 'a failed attempt must not keep the bridge pending');
  assert.equal(status.loggedIn, true, 'the valid cookie must stay visible after the failure');
});
