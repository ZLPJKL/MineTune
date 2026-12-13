#!/usr/bin/env node
'use strict';

// Live check for the full desktop mode exit entry.
//
// Requires a running MineTune with --remote-debugging-port:
//   node scripts/check-desktop-mode-exit-live.js <port>
//
// Verifies, in a real embedded-desktop session:
//   1. the desktop control panel exposes an exit action,
//   2. clicking it leaves the desktop mode and closes the panel,
//   3. the Escape exit path stays armed while the mode is on, and is released
//      once the mode is off (a global Escape capture must not outlive it),
//   4. the app ends up outside desktop mode.

const assert = require('node:assert/strict');

const port = Number(process.argv[2] || 0);
assert(Number.isInteger(port) && port > 0,
  'Usage: node scripts/check-desktop-mode-exit-live.js <remote-debugging-port>');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.sequence = 0;
    this.pending = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (!message.id || !this.pending.has(message.id)) return;
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || 'CDP request failed'));
      else pending.resolve(message.result);
    });
  }

  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    return new CdpClient(socket);
  }

  call(method, params = {}) {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const response = await this.call('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception && response.exceptionDetails.exception.description
        || response.exceptionDetails.text || 'Renderer evaluation failed');
    }
    return response.result && response.result.value;
  }

  close() {
    try { this.socket.close(); } catch (_) { }
  }
}

async function mainTarget(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    try {
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
      const target = targets.find((item) => item.type === 'page'
        && /127\.0\.0\.1/.test(String(item.url || ''))
        && !/\/wallpaper\.html(?:[?#]|$)/.test(String(item.url || '')));
      if (target && target.webSocketDebuggerUrl) return target;
    } catch (_) { }
    await sleep(120);
  }
  throw new Error('MineTune CDP target was not ready');
}

async function waitForStatus(client, predicate, label, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() <= deadline) {
    last = await client.evaluate('(async () => (await desktopWindow.getWallpaperModeStatus()).status || {})()');
    if (predicate(last || {})) return last;
    await sleep(120);
  }
  throw new Error('timed out waiting for ' + label + ': ' + JSON.stringify(last));
}

async function enableDesktopMode(client) {
  await client.evaluate(`(async () => {
    // Close anything that legitimately owns Escape before testing the exit.
    ['fx-panel', 'playlist-panel', 'login-modal', 'user-modal'].forEach(function (id) {
      var node = document.getElementById(id);
      if (node) node.classList.remove('show', 'peek');
    });
    var status = (await desktopWindow.getWallpaperModeStatus()).status || {};
    if (status.enabled === true) return true;
    fx.wallpaperMode = true;
    updateFxInputs();
    await applyWallpaperModeState(true);
    return true;
  })()`);
  await waitForStatus(client, (status) => status.enabled === true && status.interactive === true, 'desktop mode on');
}

async function main() {
  const target = await mainTarget();
  const client = await CdpClient.connect(target.webSocketDebuggerUrl);
  try {
    await waitForReady(client);
    await enableDesktopMode(client);

    const panel = await client.evaluate(`(() => {
      const button = document.getElementById('desktop-mode-exit-button');
      const handle = document.getElementById('desktop-mode-control-handle');
      if (!button || !handle) return { hasButton: false };
      handle.click();
      return {
        hasButton: true,
        label: (button.querySelector('strong') || {}).textContent || '',
        panelOpen: document.getElementById('desktop-mode-control-dock').classList.contains('is-open'),
      };
    })()`);
    assert.equal(panel.hasButton, true, 'the desktop control panel is missing its exit action');
    assert.equal(panel.panelOpen, true, 'the exit action could not be reached through the control handle');
    assert.match(panel.label, /退出桌面模式/, 'the exit action label must name the mode');
    const armed = await client.evaluate('(async () => (await desktopWindow.getWallpaperModeStatus()).status || {})()');
    assert.equal(armed.escapeShortcutRegistered, true,
      'the promised Escape exit must be armed while the desktop mode is active');

    const clicked = await client.evaluate(`(() => {
      const button = document.getElementById('desktop-mode-exit-button');
      button.click();
      return {
        dockOpen: document.getElementById('desktop-mode-control-dock').classList.contains('is-open'),
        panelHidden: document.getElementById('desktop-mode-control-panel').getAttribute('aria-hidden'),
      };
    })()`);
    assert.equal(clicked.dockOpen, false, 'clicking exit must close the desktop control panel');
    assert.equal(clicked.panelHidden, 'true', 'the closed panel must report aria-hidden=true');
    const afterExit = await waitForStatus(client, (status) => status.enabled !== true, 'desktop mode off after the exit button');
    assert.notEqual(afterExit.escapeShortcutRegistered, true,
      'the global Escape capture must be released once the desktop mode is off');

    console.log(JSON.stringify({
      ok: true,
      exitButtonVerified: true,
      exitButtonClosesPanel: true,
      escapeShortcutArmedWhileOn: true,
      escapeShortcutReleasedAfterExit: true,
      finalStatus: { enabled: afterExit.enabled === true, active: afterExit.active === true },
    }, null, 2));
  } finally {
    try {
      await client.evaluate(`(async () => {
        try {
          const status = (await desktopWindow.getWallpaperModeStatus()).status || {};
          if (status.enabled === true) {
            fx.wallpaperMode = false;
            updateFxInputs();
            await applyWallpaperModeState(true);
          }
        } catch (_) { }
        return true;
      })()`);
    } catch (_) { }
    client.close();
  }
}

async function waitForReady(client, timeoutMs = 40000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() <= deadline) {
    last = await client.evaluate(`(() => ({
      url: location.href,
      splash: !!document.getElementById('splash'),
      shell: !!document.body && document.body.classList.contains('desktop-shell'),
      globals: typeof fx === 'object' && typeof applyWallpaperModeState === 'function',
      desktopApi: !!(window.desktopWindow && typeof desktopWindow.getWallpaperModeStatus === 'function'),
    }))()`).catch((error) => ({ error: String(error && error.message || error) }));
    if (last && last.shell && last.globals && last.desktopApi) return last;
    if (last && last.splash && !last.shell) {
      await client.evaluate('(() => { const splash = document.getElementById("splash"); if (splash) splash.click(); return true; })()').catch(() => { });
    }
    await sleep(400);
  }
  throw new Error('MineTune renderer was not ready: ' + JSON.stringify(last));
}

main().catch((error) => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
