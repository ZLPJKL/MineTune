'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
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
  assert.match(csp, /script-src[^;]*https:\/\/cdn\.jsdelivr\.net/, 'optional AI helpers must be loadable from their documented CDN');
  assert.match(csp, /script-src[^;]*'wasm-unsafe-eval'/, 'MediaPipe and ONNX helpers compile WebAssembly');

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

test('index modules load as one ordered, revalidated bundle instead of serial synchronous requests', async () => {
  const publicDir = path.resolve(__dirname, '..', 'public');
  const loaderPath = path.join(publicDir, 'js', 'index-loader.js');
  const loader = fs.readFileSync(loaderPath, 'utf8');
  assert.match(loader, /minetune-index-bundle\.js/, 'the HTTP startup path must use the server-built bundle');
  assert.match(loader, /location\.protocol !== 'http:'/, 'file:// pages need an offline fallback');
  const match = loader.match(/const modulePaths = \[([\s\S]*?)\];/);
  assert.ok(match, 'index-loader must keep the ordered module manifest');
  const modulePaths = [...match[1].matchAll(/'([^']+)'/g)].map((item) => item[1]);
  assert.ok(modulePaths.length > 100);

  const url = baseUrl + '/js/minetune-index-bundle.js';
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /javascript/);
  const etag = response.headers.get('etag');
  assert.ok(etag, 'the bundle must expose an ETag for cache revalidation');
  const bundle = await response.text();
  const firstSource = fs.readFileSync(path.join(publicDir, modulePaths[0]), 'utf8');
  const lastSource = fs.readFileSync(path.join(publicDir, modulePaths[modulePaths.length - 1]), 'utf8');
  assert.ok(bundle.startsWith(firstSource), 'the bundle must start with the first module');
  assert.ok(bundle.includes(lastSource.trimEnd()), 'the bundle must include the last module');
  assert.ok(bundle.indexOf(lastSource) > bundle.indexOf(firstSource), 'module order must be preserved');

  const revalidated = await fetch(url, { headers: { 'If-None-Match': etag } });
  assert.equal(revalidated.status, 304);
});

test('static assets use a content hash ETag so asar mtimes cannot keep stale files', async () => {
  const url = baseUrl + '/js/index-loader.js';
  const response = await fetch(url);
  assert.equal(response.status, 200);
  const etag = response.headers.get('etag');
  const expected = '"' + crypto.createHash('sha1')
    .update(fs.readFileSync(path.resolve(__dirname, '..', 'public', 'js', 'index-loader.js')))
    .digest('hex') + '"';
  assert.equal(etag, expected);
  const revalidated = await fetch(url, { headers: { 'If-None-Match': etag } });
  assert.equal(revalidated.status, 304);
});
