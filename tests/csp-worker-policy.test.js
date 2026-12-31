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
  assert.doesNotMatch(csp, /cdn\.jsdelivr\.net/, 'runtime code must not come from third-party CDNs');
  assert.match(csp, /script-src[^;]*'wasm-unsafe-eval'/, 'MediaPipe and ONNX helpers compile WebAssembly');
  assert.match(csp, /default-src 'self'/, 'unlisted fetch directives must not fall back to an open policy');
  assert.match(csp, /connect-src 'self'/, 'renderer API calls must stay on the local app origin');
  assert.match(csp, /frame-src 'self'/, 'unexpected remote frames must be blocked');
  assert.match(csp, /font-src 'self' data: blob:/, 'bundled and custom font payloads need explicit sources');
  assert.match(csp, /media-src 'self' blob: data: minetune-local:/, 'local music must keep loading through its registered scheme');
  assert.match(csp, /img-src 'self' data: blob: minetune-local:/, 'local and inline cover images must keep loading');
  assert.match(csp, /form-action 'self'/, 'forms must not submit to remote origins');

  const workerSrc = /worker-src([^;]+)/.exec(csp);
  assert.ok(workerSrc, "CSP must declare worker-src; otherwise it falls back to script-src and 'self' never matches blob:");
  assert.match(workerSrc[1], /'self'/, 'worker-src must allow same-origin workers');
  assert.match(workerSrc[1], /blob:/, 'the tempo worker is created from a Blob URL, so worker-src needs blob:');
});

test('optional AI and gesture runtimes are vendored locally with WebAssembly MIME', async () => {
  const gesture = fs.readFileSync(path.resolve(__dirname, '..', 'public', 'js', 'modules', '10-shell', '00-gesture-control.js'), 'utf8');
  const depth = fs.readFileSync(path.resolve(__dirname, '..', 'public', 'js', 'modules', '02-visual', '15-ripples-cover-depth.js'), 'utf8');
  assert.doesNotMatch(gesture, /https:\/\/cdn\.jsdelivr\.net/);
  assert.match(gesture, /vendor\/mediapipe\//);
  assert.match(gesture, /locateFile:\s*function \(f\)\s*\{\s*return gestureVendorBase \+ f;/);
  assert.doesNotMatch(depth, /https:\/\/cdn\.jsdelivr\.net/);
  assert.match(depth, /vendor\/transformers\/transformers\.js/);
  assert.match(depth, /wasmPaths = new URL\('vendor\/transformers\/', document\.baseURI\)\.href/);

  const required = [
    'vendor/transformers/transformers.js',
    'vendor/transformers/ort-wasm-simd.wasm',
    'vendor/transformers/ort-wasm.wasm',
    'vendor/mediapipe/camera_utils.js',
    'vendor/mediapipe/hands.js',
    'vendor/mediapipe/hands.binarypb',
    'vendor/mediapipe/hands_solution_packed_assets.data',
    'vendor/mediapipe/hands_solution_wasm_bin.wasm',
    'vendor/mediapipe/hands_solution_simd_wasm_bin.wasm',
  ];
  for (const relative of required) {
    assert.ok(fs.existsSync(path.resolve(__dirname, '..', 'public', relative)), 'missing vendored file: ' + relative);
  }
  const runtime = await fetch(baseUrl + '/vendor/transformers/transformers.js');
  assert.equal(runtime.status, 200);
  assert.match(runtime.headers.get('content-type') || '', /application\/javascript/);
  const wasm = await fetch(baseUrl + '/vendor/transformers/ort-wasm-simd.wasm');
  assert.equal(wasm.status, 200);
  assert.equal(wasm.headers.get('content-type'), 'application/wasm');
  await wasm.arrayBuffer();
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
  assert.ok(!modulePaths.includes('js/modules/07-fx/09-console-workspace.js'));
  assert.ok(!modulePaths.includes('js/modules/07-fx/03-wallpaper-engine-library.js'));
  assert.ok(!modulePaths.includes('js/modules/03-beat/06-sonic-audio-monitor.js'));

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

test('optional feature modules are split into lazy chunks outside the startup bundle', async () => {
  const publicDir = path.resolve(__dirname, '..', 'public');
  const loader = fs.readFileSync(path.join(publicDir, 'js', 'index-loader.js'), 'utf8');
  assert.match(loader, /window\.MineTuneLazyModules =/);
  assert.match(loader, /loadLazyGroup\('fxWorkspace'\)/);
  assert.match(loader, /loadLazyGroup\('sonicMonitor'\)/);
  const lazyMatch = loader.match(/const lazyModuleGroups\s*=\s*\{([\s\S]*?)\n  \};/);
  assert.ok(lazyMatch, 'lazy module groups must be declared in index-loader');
  const lazyPaths = [...lazyMatch[1].matchAll(/'([^']+)'/g)].map((item) => item[1]);
  for (const relative of lazyPaths) {
    assert.ok(fs.existsSync(path.join(publicDir, relative)), 'missing lazy module: ' + relative);
  }
  const bundle = await fetch(baseUrl + '/js/minetune-index-bundle.js').then((response) => response.text());
  assert.doesNotMatch(bundle, /function organizeFxConsoleWorkspace\(/);
  assert.doesNotMatch(bundle, /function initializeWallpaperEngineLibrary\(/);
  assert.doesNotMatch(bundle, /function stepSonicAudioMonitor\(/);
  for (const relative of lazyPaths) {
    const response = await fetch(baseUrl + '/' + relative);
    assert.equal(response.status, 200, 'lazy module must be served: ' + relative);
    assert.match(response.headers.get('content-type') || '', /javascript/);
  }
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
