'use strict';

// Live check for the desktop-lyrics hit region.
//
// Loads public/desktop-lyrics.html in a real Electron window with a stub
// overlay bridge, then verifies:
//   1. a locked window never installs a clipping shape (and clears it once),
//   2. an unlocked window installs a padded band around the text (plus
//      hint/close pill) that is larger than the text but smaller than the
//      whole stage, and a drag can start just outside the glyphs,
//   3. pointer moves that keep the hint hidden do not spam IPC,
//   4. the hint region is refreshed after its entrance transition.
//
// Run with: node_modules\.bin\electron scripts\check-desktop-lyrics-hit-region.js

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const appRoot = path.resolve(__dirname, '..');
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-lyrics-hit-'));
const preloadPath = path.join(workDir, 'stub-preload.js');

const PRELOAD_STUB = `
window.__calls = { shape: [], hot: [], capture: [], drag: [], lock: [], move: [], close: 0 };
function record(key) { return function () { window.__calls[key].push(Array.prototype.slice.call(arguments)); return Promise.resolve({ ok: true }); }; }
window.desktopOverlay = {
  setLyricsShape: record('shape'),
  setLyricsHotBounds: record('hot'),
  setLyricsPointerCapture: record('capture'),
  setLyricsDrag: record('drag'),
  setLyricsLockState: record('lock'),
  moveLyricsBy: record('move'),
  closeLyrics: function () { window.__calls.close += 1; return Promise.resolve({ ok: true }); },
  onLyricsState: function (cb) { window.__pushLyricsState = cb; }
};
`;

const IN_PAGE_SCRIPT = `(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const fail = [];
  const check = (ok, message) => { if (!ok) fail.push(message); };
  const reset = () => { window.__calls.shape.length = 0; window.__calls.hot.length = 0; window.__calls.capture.length = 0; };

  for (let i = 0; i < 100 && typeof window.applyState !== 'function'; i += 1) await wait(50);
  if (typeof window.applyState !== 'function') return JSON.stringify({ ok: false, fail: ['page script never initialised'] });

  // 1. Locked: repeated state pushes must not install rects, only one clear.
  window.applyState({ enabled: true, clickThrough: true, text: '测试桌面歌词文字内容', opacity: 1, size: 1, playing: true, progress: 1, progressSpan: 4 });
  reset();
  for (let i = 0; i < 4; i += 1) {
    window.applyState({ progress: 1 + i * 0.2, playing: true });
    await wait(30);
  }
  const lockedShapeCalls = window.__calls.shape.slice();
  check(lockedShapeCalls.every((args) => Array.isArray(args[0]) && args[0].length === 0), 'locked pushes must only send an empty shape');
  check(lockedShapeCalls.length <= 1, 'the shape clear must be sent once, got ' + lockedShapeCalls.length);

  // 2. Unlocked: a padded band around the text comes back.
  reset();
  window.applyState({ clickThrough: false });
  await wait(60);
  const unlocked = window.__calls.shape[window.__calls.shape.length - 1];
  check(!!unlocked && Array.isArray(unlocked[0]) && unlocked[0].length >= 1, 'unlocked window must install at least the text band');
  if (unlocked && Array.isArray(unlocked[0]) && unlocked[0].length) {
    const rect = unlocked[0][0];
    const lineRect = document.getElementById('line').getBoundingClientRect();
    const stageRect = document.getElementById('stage').getBoundingClientRect();
    check(rect.width > 1 && rect.height > 1, 'text band must have a positive size');
    check(rect.width >= lineRect.width + 40, 'text band must be wider than the text, got ' + rect.width + ' vs ' + lineRect.width);
    check(rect.width < stageRect.width, 'text band must be smaller than the stage, got ' + rect.width + ' vs ' + stageRect.width);
    check(rect.height < stageRect.height, 'text band must be shorter than the stage, got ' + rect.height + ' vs ' + stageRect.height);
  }

  // 2b. Unlocked: far stage space must stay click-through, while the padded
  //     band just outside the glyphs must start a drag and emit a move.
  reset();
  const stageEl = document.getElementById('stage');
  const stageArea = stageEl.getBoundingClientRect();
  const lineEl = document.getElementById('line');
  const lineArea = lineEl.getBoundingClientRect();
  const farX = Math.round(stageArea.left + 12);
  const farY = Math.round(stageArea.top + 12);
  stageEl.dispatchEvent(new PointerEvent('pointerdown', { clientX: farX, clientY: farY, button: 0, buttons: 1, pointerId: 1, screenX: farX + 100, screenY: farY + 100, bubbles: true }));
  stageEl.dispatchEvent(new PointerEvent('pointermove', { clientX: farX + 20, clientY: farY + 10, button: 0, buttons: 1, pointerId: 1, screenX: farX + 130, screenY: farY + 110, bubbles: true }));
  stageEl.dispatchEvent(new PointerEvent('pointerup', { clientX: farX + 20, clientY: farY + 10, button: 0, buttons: 0, pointerId: 1, screenX: farX + 130, screenY: farY + 110, bubbles: true }));
  check(window.__calls.move.length === 0, 'far stage space must stay click-through, got ' + window.__calls.move.length + ' move(s)');

  reset();
  const px = Math.round(lineArea.right + 18);
  const py = Math.round(lineArea.top + lineArea.height / 2);
  stageEl.dispatchEvent(new PointerEvent('pointerdown', { clientX: px, clientY: py, button: 0, buttons: 1, pointerId: 1, screenX: px + 100, screenY: py + 100, bubbles: true }));
  stageEl.dispatchEvent(new PointerEvent('pointermove', { clientX: px + 20, clientY: py + 10, button: 0, buttons: 1, pointerId: 1, screenX: px + 130, screenY: py + 110, bubbles: true }));
  stageEl.dispatchEvent(new PointerEvent('pointerup', { clientX: px + 20, clientY: py + 10, button: 0, buttons: 0, pointerId: 1, screenX: px + 130, screenY: py + 110, bubbles: true }));
  await wait(20);
  check(window.__calls.drag.some((args) => args[0] === true), 'dragging from the padded band must start a drag');
  check(window.__calls.move.length >= 1, 'dragging from the padded band must move the window, got ' + window.__calls.move.length);

  // 3. Pointer moves with a hidden hint must not reach IPC at all.
  window.hideInteractionHint();
  await wait(260);
  reset();
  for (let i = 0; i < 25; i += 1) {
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 3, clientY: 3, bubbles: true, buttons: 0, pointerId: 1 }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 3, clientY: 3, bubbles: true }));
    await wait(8);
  }
  check(window.__calls.shape.length === 0, 'pointer moves outside the lyrics must not send shapes, got ' + window.__calls.shape.length);
  check(window.__calls.hot.length === 0, 'pointer moves outside the lyrics must not send hot bounds, got ' + window.__calls.hot.length);

  // 4. Showing the hint publishes the pill (and close button) immediately and
  //    refreshes the rect after the entrance transition.
  reset();
  window.setHintVisible(true);
  await wait(60);
  const immediate = window.__calls.shape.length;
  await wait(260);
  const settled = window.__calls.shape[window.__calls.shape.length - 1];
  check(immediate >= 1, 'showing the hint must publish its region');
  check(!!settled && settled[0].length >= 2, 'the hint region must include the pill, got ' + (settled && settled[0] && settled[0].length));
  check(window.__calls.shape.length >= 2, 'the settled hint rect needs a refresh after the transition, got ' + window.__calls.shape.length);

  // 5. Relocking clears the shape again exactly once.
  reset();
  window.applyState({ clickThrough: true });
  await wait(60);
  window.applyState({ progress: 2.1 });
  await wait(30);
  const relocked = window.__calls.shape.slice();
  check(relocked.every((args) => Array.isArray(args[0]) && args[0].length === 0), 'relocking must send an empty shape');
  check(relocked.length === 1, 'relocking must clear once, got ' + relocked.length);

  return JSON.stringify({ ok: fail.length === 0, fail });
})()`;

async function main() {
  fs.writeFileSync(preloadPath, PRELOAD_STUB, 'utf8');
  app.setPath('userData', path.join(workDir, 'userData'));
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  await app.whenReady();

  const win = new BrowserWindow({
    width: 920,
    height: 300,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: false,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) console.log('[page]', message);
  });
  await win.loadFile(path.join(appRoot, 'public', 'desktop-lyrics.html'));
  const raw = await win.webContents.executeJavaScript(IN_PAGE_SCRIPT, true);
  const result = JSON.parse(raw);
  if (!result.ok) {
    console.error('[FAIL] desktop lyrics hit region:', (result.fail || []).join(' | '));
    app.exit(1);
    return;
  }
  console.log('[OK] desktop lyrics hit region: locked windows stay unshaped, unlocked windows publish a padded text band (smaller than the stage) that can start a drag, pointer moves stay silent.');
  app.exit(0);
}

main().catch((error) => {
  console.error('[FAIL] desktop lyrics hit region:', error && error.stack || error);
  app.exit(1);
});

process.on('exit', () => {
  try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) { }
});
