'use strict';

// Headless CDP smoke test for the Electron shell. It deliberately avoids
// provider network calls so it can run on a fresh machine/CI runner:
// startup -> API auth -> login node graph -> H immersive toggle -> disclaimer.
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ELECTRON = require('electron');
const QA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-e2e-'));
const DEBUG_PORT = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitFor(check, timeoutMs, label) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const value = await check();
        if (value) return resolve(value);
      } catch (_) { }
      if (Date.now() - started > timeoutMs) return reject(new Error('timeout waiting for ' + label));
      setTimeout(tick, 150);
    };
    tick();
  });
}

async function main() {
  fs.writeFileSync(path.join(QA_DIR, '.cookie'), 'MUSIC_U=e2e-session; __csrf=e2e-csrf', 'utf8');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.MINETUNE_STARTUP_QA_USER_DATA = QA_DIR;
  env.MINETUNE_STARTUP_QA_HIDDEN = '1';
  delete env.MINETUNE_API_TOKEN;

  const child = spawn(ELECTRON, ['.', '--remote-debugging-port=' + DEBUG_PORT], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  let ws = null;
  try {
    const debugPort = await waitFor(() => {
      const match = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      return match ? Number(match[1]) : 0;
    }, 20000, 'Electron devtools port');

    const target = await waitFor(async () => {
      const response = await fetch('http://127.0.0.1:' + debugPort + '/json');
      if (!response.ok) return null;
      const list = await response.json();
      return list.find((item) => item.type === 'page' && /^http:\/\/127\.0\.0\.1:/.test(item.url)) || null;
    }, 25000, 'main page target');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    let seq = 0;
    const pending = new Map();
    const exceptions = [];
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        const entry = pending.get(message.id);
        pending.delete(message.id);
        message.error ? entry.reject(new Error(JSON.stringify(message.error))) : entry.resolve(message.result);
        return;
      }
      if (message.method === 'Runtime.exceptionThrown') {
        const detail = message.params.exceptionDetails || {};
        exceptions.push(String(detail.exception && detail.exception.description || detail.text || ''));
      }
    };
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) => {
      const result = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'evaluate failed');
      return result.result.value;
    };
    const click = async (selector) => {
      const hit = await evaluate(`(() => {
        const node = document.querySelector(${JSON.stringify(selector)});
        if (!node) return false;
        node.click();
        return true;
      })()`);
      assert.equal(hit, true, 'missing clickable element: ' + selector);
    };
    const pressH = async () => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'h', code: 'KeyH', windowsVirtualKeyCode: 72, nativeVirtualKeyCode: 72 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'h', code: 'KeyH', windowsVirtualKeyCode: 72, nativeVirtualKeyCode: 72 });
    };

    await send('Runtime.enable');
    await waitFor(() => evaluate('!!document.getElementById("splash")'), 15000, 'splash');
    await click('#splash');
    await sleep(1200);

    // First-run disclaimer may cover the shell; dismiss it before the rest.
    if (await evaluate('document.getElementById("disclaimer-modal")?.classList.contains("show")')) {
      await click('#disclaimer-modal .disclaimer-accept-btn');
      await sleep(300);
    }

    assert.match(await evaluate('document.body.className'), /desktop-shell/);
    const encryptedCookie = await waitFor(() => {
      try {
        const raw = fs.readFileSync(path.join(QA_DIR, '.cookie'), 'utf8');
        return raw.startsWith('MTENC1:') ? raw : '';
      } catch (_) {
        return '';
      }
    }, 5000, 'encrypted provider cookie').catch(() => '');
    assert.match(encryptedCookie, /^MTENC1:/, 'provider cookie should be encrypted at rest');
    assert.equal(await evaluate('fetch("/api/discover/home", {cache:"no-store"}).then(r => r.status)'), 200);
    assert.equal(await evaluate('fetch("/api/discover/home", {cache:"no-store", credentials:"omit"}).then(r => r.status)'), 401);

    await click('#user-btn');
    await sleep(600);
    assert.equal(await evaluate('document.getElementById("login-modal").classList.contains("show")'), true);
    assert.deepEqual(
      (await evaluate('[...document.querySelectorAll("#login-modal button[data-login-provider]")].map((node) => node.id).filter(Boolean)')).sort(),
      ['login-provider-netease', 'login-provider-qq', 'login-provider-qishui'].sort()
    );
    await click('#login-modal .login-panel-close');
    await sleep(250);

    assert.equal(await evaluate('document.body.classList.contains("immersive-mode")'), false);
    await pressH();
    await sleep(350);
    assert.equal(await evaluate('document.body.classList.contains("immersive-mode")'), true);
    await pressH();
    await sleep(350);
    assert.equal(await evaluate('document.body.classList.contains("immersive-mode")'), false);

    await click('#disclaimer-btn');
    await sleep(350);
    assert.equal(await evaluate('document.getElementById("disclaimer-modal").classList.contains("show")'), true);
    assert.match(await evaluate('document.querySelector("#disclaimer-modal .disclaimer-list").innerText'), /免费使用/);
    await click('#disclaimer-modal .disclaimer-accept-btn');
    await sleep(250);
    assert.equal(await evaluate('document.getElementById("disclaimer-modal").classList.contains("show")'), false);

    const unexpected = exceptions.filter((text) => text && !/Failed to construct 'URL'/.test(text));
    assert.deepEqual(unexpected, [], 'renderer exceptions: ' + unexpected.join('\n'));
    console.log('[e2e] startup, API auth, login graph, H immersive, disclaimer: OK');
  } finally {
    try { if (ws) ws.close(); } catch (_) { }
    try { child.kill(); } catch (_) { }
    if (process.platform === 'win32') {
      try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (_) { }
    }
    await sleep(500);
    try { fs.rmSync(QA_DIR, { recursive: true, force: true }); } catch (_) { }
    if (stderr && /Error|Exception/.test(stderr)) {
      console.error(stderr.split(/\r?\n/).slice(-12).join('\n'));
    }
  }
}

main().catch((error) => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
