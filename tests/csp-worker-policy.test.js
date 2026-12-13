'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-csp-'));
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

test('the app CSP allows the blob worker the beat analyser builds', async () => {
  const response = await fetch(baseUrl + '/');
  assert.equal(response.status, 200);
  const csp = response.headers.get('content-security-policy') || '';
  assert.match(csp, /script-src 'self' 'unsafe-inline'/, 'script-src must keep allowing same-origin and inline scripts');

  const workerSrc = /worker-src([^;]+)/.exec(csp);
  assert.ok(workerSrc, "CSP must declare worker-src; otherwise it falls back to script-src and 'self' never matches blob:");
  assert.match(workerSrc[1], /'self'/, 'worker-src must allow same-origin workers');
  assert.match(workerSrc[1], /blob:/, 'the tempo worker is created from a Blob URL, so worker-src needs blob:');
});

test('the tempo worker still uses a Blob URL, so the CSP contract stays required', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '..', 'public', 'js', 'modules', '03-beat', '00-tempo-worker-cache-prefetch.js'), 'utf8');
  assert.match(source, /URL\.createObjectURL\(new Blob\(/);
  assert.match(source, /new Worker\(getMusicTempoWorkerUrl\(\)\)/);
  assert.match(source, /importScripts\(d\.scriptUrl/, 'the worker loads music-tempo through importScripts from the same origin');
});
