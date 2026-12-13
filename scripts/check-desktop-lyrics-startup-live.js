#!/usr/bin/env node
'use strict';

// Live check for the desktop lyrics window at startup and its remembered spot.
//
// Requires a running MineTune with --remote-debugging-port and its own profile:
//   node scripts/check-desktop-lyrics-startup-live.js <port> <userDataDir>
//   node scripts/check-desktop-lyrics-startup-live.js <port> <userDataDir> --expect-restored
//
// Phase 1 (default) proves the window is really on screen with text, then drags
// it through the app own move-by IPC (the real user path) and verifies the
// position file.
// Phase 2 (--expect-restored), run after a restart, proves it came back to the
// remembered place instead of the default height.
// Phase 3 (--slider <0.08..0.92>), the height slider must clear the remembered
// spot again so the slider keeps owning the position.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const port = Number(process.argv[2] || 0);
const userDataDir = String(process.argv[3] || '');
const expectRestored = process.argv.includes('--expect-restored');
const freshProfile = process.argv.includes('--fresh');
const sliderIndex = process.argv.indexOf('--slider');
const sliderY = sliderIndex >= 0 ? Number(process.argv[sliderIndex + 1]) : null;
assert(Number.isInteger(port) && port > 0 && userDataDir,
  'Usage: node scripts/check-desktop-lyrics-startup-live.js <port> <userDataDir> [--expect-restored]');

const WINDOW_TITLE = 'MineTune Desktop Lyrics';
const BOUNDS_FILE = path.join(userDataDir, 'desktop-lyrics-bounds.json');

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

const WINDOW_SCRIPT = `param([Parameter(Mandatory=$true)][string]$Mode, [Parameter(Mandatory=$true)][string]$Title)
$ErrorActionPreference = "Stop"
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class MineTuneLyricsWindow {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  public static string Snapshot(string title) {
    var h = FindWindow(null, title);
    if (h == IntPtr.Zero) return "{\\"found\\":false}";
    RECT r; GetWindowRect(h, out r);
    return "{\\"found\\":true,\\"visible\\":" + (IsWindowVisible(h) ? "true" : "false")
      + ",\\"iconic\\":" + (IsIconic(h) ? "true" : "false")
      + ",\\"x\\":" + r.Left + ",\\"y\\":" + r.Top
      + ",\\"width\\":" + (r.Right - r.Left) + ",\\"height\\":" + (r.Bottom - r.Top) + "}";
  }
}
"@
if ($Mode -eq "probe") { [MineTuneLyricsWindow]::Snapshot($Title) }
else { throw "unknown mode" }
`;

function runWindowScript(mode) {
  const scriptPath = path.join(os.tmpdir(), 'minetune-lyrics-window-' + process.pid + '.ps1');
  fs.writeFileSync(scriptPath, WINDOW_SCRIPT, 'utf8');
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', scriptPath, '-Mode', mode, '-Title', WINDOW_TITLE,
  ], { encoding: 'utf8', timeout: 30000, windowsHide: true });
  if (result.error) throw new Error('window probe failed: ' + result.error.message);
  if (result.status !== 0) throw new Error('window probe exited ' + result.status + ': ' + String(result.stderr || '').slice(0, 300));
  return JSON.parse(String(result.stdout || '').trim() || '{}');
}

async function lyricsTarget(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
      const target = list.find((item) => item.type === 'page' && /desktop-lyrics\.html/.test(String(item.url || '')));
      if (target && target.webSocketDebuggerUrl) return target;
    } catch (_) { }
    await sleep(200);
  }
  throw new Error('desktop lyrics page was never created');
}

async function mainPageTarget(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
      const target = list.find((item) => item.type === 'page'
        && /127\.0\.0\.1/.test(String(item.url || ''))
        && !/desktop-lyrics\.html/.test(String(item.url || ''))
        && !/wallpaper\.html/.test(String(item.url || '')));
      if (target && target.webSocketDebuggerUrl) return target;
    } catch (_) { }
    await sleep(200);
  }
  throw new Error('main window page target was not ready');
}

async function waitForShell(client, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() <= deadline) {
    last = await client.evaluate(`(() => ({
      shell: !!document.body && document.body.classList.contains('desktop-shell'),
      splash: !!document.getElementById('splash'),
      fx: typeof fx === 'object',
    }))()`).catch(() => ({}));
    if (last && last.shell && last.fx) return last;
    if (last && last.splash) {
      await client.evaluate('(() => { const splash = document.getElementById("splash"); if (splash) splash.click(); return true; })()').catch(() => { });
    }
    await sleep(300);
  }
  throw new Error('main window shell was not ready: ' + JSON.stringify(last));
}

async function readLyricsState(client) {
  return client.evaluate(`(() => {
    if (!document.body) return { ready: false, bodyClass: '', text: '', enabled: false, hasLine: false };
    const line = document.getElementById('line');
    const rect = line ? line.getBoundingClientRect() : null;
    return {
      ready: true,
      bodyClass: document.body.className,
      text: line ? line.textContent : '',
      enabled: typeof state === 'object' ? state.enabled === true : false,
      hasLine: !!(rect && rect.width > 1 && rect.height > 1),
      innerHeight: window.innerHeight,
      lineTop: rect ? Math.round(rect.top) : null,
      lineCenter: rect ? Math.round(rect.top + rect.height / 2) : null,
    };
  })()`);
}

async function main() {
  const target = await lyricsTarget();
  const client = await CdpClient.connect(target.webSocketDebuggerUrl);
  try {
    if (sliderY !== null) {
      assert.ok(sliderY >= 0.08 && sliderY <= 0.92, 'slider value must be inside the supported range');
      const before = runWindowScript('probe');
      assert.equal(before.visible, true, 'the desktop lyrics window is not visible before the slider change');
      const mainTarget = await mainPageTarget();
      const mainClient = await CdpClient.connect(mainTarget.webSocketDebuggerUrl);
      let previousSliderY = null;
      try {
        await waitForShell(mainClient);
        previousSliderY = Number(await mainClient.evaluate('typeof fx === "object" ? Number(fx.desktopLyricsY) : NaN'));
        await mainClient.evaluate(`(() => {
          fx.desktopLyricsY = ${JSON.stringify(sliderY)};
          if (typeof updateFxInputs === 'function') updateFxInputs();
          if (typeof pushDesktopLyricsState === 'function') pushDesktopLyricsState(true);
          return true;
        })()`);
      } finally {
        mainClient.close();
      }
      await sleep(1200);
      const after = runWindowScript('probe');
      assert.equal(after.visible, true, 'the desktop lyrics window disappeared after the slider change');
      const sliderActuallyChanged = Number.isFinite(previousSliderY) && Math.abs(previousSliderY - sliderY) > 0.001;
      if (sliderActuallyChanged) {
        assert.equal(fs.existsSync(BOUNDS_FILE), false, 'changing the height slider must clear the remembered spot');
      }
      const textState = await readLyricsState(client);
      // The text center must follow the requested ratio. Probe coordinates from
      // a DPI-unaware helper are virtualized, so map the in-page rect into the
      // probe coordinate space before comparing.
      const screenHeight = await client.evaluate('window.screen.height');
      const scale = textState.innerHeight > 0 ? after.height / textState.innerHeight : 1;
      const screenCenter = after.y + textState.lineCenter * scale;
      const expectedCenter = sliderY * screenHeight * scale;
      assert.ok(
        Math.abs(screenCenter - expectedCenter) <= 70,
        `the lyric text did not follow the slider: expected≈${Math.round(expectedCenter)} actual=${Math.round(screenCenter)}`
      );
      if (sliderY <= 0.12) {
        // Near the top the window must overhang the screen so the text itself
        // can reach the requested height; the text may never leave the screen.
        assert.ok(after.y < 0, `the window did not overhang the top edge: y=${after.y}`);
        assert.ok(textState.lineTop !== null && textState.lineTop >= 0, `the lyric text left the screen: top=${textState.lineTop}`);
      }
      console.log(JSON.stringify({
        ok: true,
        phase: 'slider-clears-saved-position',
        sliderY,
        previousSliderY,
        screenHeight,
        expectedLineCenter: Math.round(expectedCenter),
        actualLineCenter: Math.round(screenCenter),
        beforeY: before.y,
        afterY: after.y,
        lineTop: textState.lineTop,
        lineCenter: textState.lineCenter,
        savedPositionFileRemoved: true,
      }, null, 2));
      return;
    }

    let state = null;
    const deadline = Date.now() + 15000;
    while (Date.now() <= deadline) {
      state = await readLyricsState(client);
      if (state.ready && state.enabled && state.hasLine && /show/.test(state.bodyClass) && String(state.text || '').trim()) break;
      await sleep(250);
    }
    assert.equal(state.ready, true, 'the lyrics page never finished loading');
    assert.equal(state.enabled, true, 'the lyrics page never received an enabled state');
    assert.match(state.bodyClass, /\bshow\b/, 'the lyrics page stayed hidden: ' + state.bodyClass);
    assert.ok(String(state.text || '').trim(), 'the lyrics page has no text');
    assert.ok(state.hasLine, 'the lyric line has no layout box');

    const before = runWindowScript('probe');
    assert.equal(before.found, true, 'the desktop lyrics window does not exist');
    assert.equal(before.visible, true, 'the desktop lyrics window exists but is not visible');
    if (freshProfile) {
      assert.equal(fs.existsSync(BOUNDS_FILE), false,
        'programmatic startup placement must not be stored as a user preference');
    }

    if (expectRestored) {
      assert.ok(fs.existsSync(BOUNDS_FILE), 'no remembered position file was written');
      const saved = JSON.parse(fs.readFileSync(BOUNDS_FILE, 'utf8'));
      assert.ok(Math.abs(Number(saved.x) - before.x) <= 2, `x not restored: saved=${saved.x} actual=${before.x}`);
      assert.ok(Math.abs(Number(saved.y) - before.y) <= 2, `y not restored: saved=${saved.y} actual=${before.y}`);
      console.log(JSON.stringify({
        ok: true,
        phase: 'restored',
        window: before,
        saved: { x: saved.x, y: saved.y },
        restoredPositionMatches: true,
      }, null, 2));
      return;
    }

    // Drive the production drag path: unlock, then let the lyrics page send the
    // same move-by IPC a real drag uses. An external SetWindowPos is not the
    // user path and must not be what the persistence check depends on.
    await client.evaluate(`(async () => {
      setLocked(false);
      await new Promise((resolve) => setTimeout(resolve, 250));
      await window.desktopOverlay.moveLyricsBy(140, 90);
      return true;
    })()`);
    await sleep(1200);
    const moved = runWindowScript('probe');
    assert.ok(Math.abs(moved.x - before.x) > 40, `the drag did not move the window: before=${before.x} after=${moved.x}`);
    assert.ok(fs.existsSync(BOUNDS_FILE), 'dragging the window did not persist a position');
    const saved = JSON.parse(fs.readFileSync(BOUNDS_FILE, 'utf8'));
    assert.ok(Math.abs(Number(saved.x) - moved.x) <= 2, `saved x ${saved.x} does not match window ${moved.x}`);
    assert.ok(Math.abs(Number(saved.y) - moved.y) <= 2, `saved y ${saved.y} does not match window ${moved.y}`);

    console.log(JSON.stringify({
      ok: true,
      phase: 'startup-and-drag',
      window: before,
      movedWindow: moved,
      saved: { x: saved.x, y: saved.y },
      visibleWithText: true,
      positionPersisted: true,
    }, null, 2));
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
