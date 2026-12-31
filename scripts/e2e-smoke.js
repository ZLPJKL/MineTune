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
const packagedExecutable = String(process.env.MINETUNE_E2E_EXECUTABLE || '').trim();
const ELECTRON = packagedExecutable ? path.resolve(ROOT, packagedExecutable) : require('electron');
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
  // Pretend the profile was last saved by 1.3.2: the desktop lyrics schema is
  // v3, the window used to be interactive by default, and the old default
  // position is 0.24. Only the lock flag may be migrated.
  fs.writeFileSync(path.join(QA_DIR, 'current-fx-autosave.json'), JSON.stringify({
    currentAutosaveSchema: 'current-fx-autosave-v2',
    autosavedAt: Date.now() - 86400000,
    desktopLyricsSchema: 'desktop-lyrics-v3',
    desktopLyricsClickThrough: false,
    desktopLyricsY: 0.24,
    lyricGlowLinked: true,
  }), 'utf8');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.MINETUNE_STARTUP_QA_USER_DATA = QA_DIR;
  env.MINETUNE_STARTUP_QA_HIDDEN = '1';
  // Its own Chromium sessionData: sharing the running profile locks browser
  // services (and makes the smoke test depend on what the user has open).
  env.MINETUNE_STARTUP_QA_CACHE_ROOT = path.join(QA_DIR, 'cache');
  delete env.MINETUNE_API_TOKEN;

  const launchArgs = packagedExecutable
    ? ['--remote-debugging-port=' + DEBUG_PORT]
    : ['.', '--remote-debugging-port=' + DEBUG_PORT];
  const child = spawn(ELECTRON, launchArgs, {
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
    await waitFor(
      () => fs.existsSync(path.join(QA_DIR, 'chromium-profile', 'Local State')),
      15000,
      'stable Chromium profile'
    );
    assert.equal(
      fs.existsSync(path.join(QA_DIR, 'cache', 'chromium', 'MineTune', 'Local State')),
      false,
      'Chromium sessionData must not stay in the cache directory'
    );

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
      // Hosted Windows runners do not guarantee an active desktop window, so
      // dispatch on the page directly instead of depending on OS focus.
      await evaluate(`(() => {
        const target = document.body;
        const init = { key: 'h', code: 'KeyH', keyCode: 72, which: 72, bubbles: true, cancelable: true };
        target.dispatchEvent(new KeyboardEvent('keydown', init));
        target.dispatchEvent(new KeyboardEvent('keyup', init));
      })()`);
    };
    const dispatchSpace = async () => {
      const key = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, text: ' ' };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
      await sleep(120);
    };
    const dispatchTab = async (shiftKey = false) => {
      const key = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers: shiftKey ? 8 : 0 };
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
      await sleep(120);
    };
    const realClick = async (selector) => {
      const point = await evaluate(`(() => {
        const node = document.querySelector(${JSON.stringify(selector)});
        if (!node) return null;
        const rect = node.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`);
      assert.ok(point, 'missing visible click target: ' + selector);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      await sleep(120);
    };

    await send('Runtime.enable');
    await waitFor(() => evaluate('!!document.getElementById("splash")'), 15000, 'splash');
    await waitFor(
      () => evaluate('typeof splashReadyToEnter !== "undefined" && splashReadyToEnter === true'),
      15000,
      'splash ready'
    );
    await dispatchSpace();
    await waitFor(
      () => evaluate('!document.body.classList.contains("splash-active")'),
      15000,
      'splash dismissed by Space'
    );
    await sleep(1200);

    // First-run disclaimer may cover the shell; dismiss it before the rest.
    if (await evaluate('document.getElementById("disclaimer-modal")?.classList.contains("show")')) {
      await click('#disclaimer-modal .disclaimer-accept-btn');
      await sleep(300);
    }

    // A pointer click leaves DOM focus on the clicked control. Space must
    // still trigger the in-app play/pause hotkey; only real text editing and
    // controls intentionally reached with keyboard Tab may keep native Space.
    await waitFor(() => evaluate('!document.body.classList.contains("splash-active")'), 5000, 'splash inactive');
    assert.equal(await evaluate('!!diyPlayerMode'), false);
    await evaluate(`(() => {
      window.__spaceHotkeyProbe = { originalTogglePlay: togglePlay, plays: 0, diyClicks: 0, inlineClicks: 0, inlineSpace: 0 };
      togglePlay = function () { window.__spaceHotkeyProbe.plays += 1; return Promise.resolve(); };
      window.__spaceHotkeyProbe.diyListener = function () { window.__spaceHotkeyProbe.diyClicks += 1; };
      document.getElementById('diy-mode-btn').addEventListener('click', window.__spaceHotkeyProbe.diyListener);
      const host = document.createElement('div');
      host.id = 'space-hotkey-qa-probe';
      host.style.cssText = 'position:fixed;left:430px;top:320px;z-index:2147483647;display:flex;gap:10px;align-items:center;';
      host.innerHTML = '<button id="space-hotkey-inline-probe" type="button" style="width:64px;height:32px">inline</button>' +
        '<input id="space-hotkey-checkbox-probe" type="checkbox" style="width:28px;height:28px;margin:0">' +
        '<input id="space-hotkey-range-probe" type="range" min="0" max="100" value="10" style="width:48px">' +
        '<input id="space-hotkey-text-probe" type="text" style="width:44px;height:28px;margin:0">';
      document.body.appendChild(host);
      document.getElementById('space-hotkey-inline-probe').addEventListener('click', function () {
        window.__spaceHotkeyProbe.inlineClicks += 1;
      });
      document.getElementById('space-hotkey-inline-probe').addEventListener('keydown', function (e) {
        if (e.code !== 'Space') return;
        window.__spaceHotkeyProbe.inlineSpace += 1;
        e.preventDefault();
      });
    })()`);

    await realClick('#diy-mode-btn');
    let spaceProbe = await evaluate(`({
      activeId: document.activeElement && document.activeElement.id,
      plays: window.__spaceHotkeyProbe.plays,
      diyClicks: window.__spaceHotkeyProbe.diyClicks,
      diy: !!diyPlayerMode
    })`);
    assert.equal(spaceProbe.activeId, 'diy-mode-btn', 'pointer click must focus the DIY button (reproduces the original bug context)');
    assert.equal(spaceProbe.diyClicks, 1);
    assert.equal(spaceProbe.diy, true);
    await dispatchSpace();
    spaceProbe = await evaluate(`({
      activeId: document.activeElement && document.activeElement.id,
      plays: window.__spaceHotkeyProbe.plays,
      diyClicks: window.__spaceHotkeyProbe.diyClicks,
      diy: !!diyPlayerMode
    })`);
    assert.equal(spaceProbe.plays, 1, 'Space after pointer-clicking DIY must run togglePlay');
    assert.equal(spaceProbe.diyClicks, 1, 'Space must not re-activate the focused DIY button');
    assert.equal(spaceProbe.diy, true);
    assert.equal(spaceProbe.activeId, 'diy-mode-btn');

    // Tab focus is a keyboard interaction: Space may activate that control.
    await dispatchTab();
    let tabProbe = await evaluate(`({
      activeId: document.activeElement && document.activeElement.id,
      action: document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-window-action'),
      yields: shouldYieldSpaceToFocusedControl(document.activeElement)
    })`);
    assert.equal(tabProbe.action, 'minimize');
    assert.equal(tabProbe.yields, true, 'keyboard Tab focus must still yield Space to native button activation');
    await dispatchTab(true);
    tabProbe = await evaluate(`({
      activeId: document.activeElement && document.activeElement.id,
      yields: shouldYieldSpaceToFocusedControl(document.activeElement)
    })`);
    assert.equal(tabProbe.activeId, 'diy-mode-btn');
    assert.equal(tabProbe.yields, true);
    await dispatchSpace();
    spaceProbe = await evaluate(`({
      plays: window.__spaceHotkeyProbe.plays,
      diyClicks: window.__spaceHotkeyProbe.diyClicks,
      diy: !!diyPlayerMode
    })`);
    assert.equal(spaceProbe.plays, 1, 'keyboard-focused button Space must not also run the playback hotkey');
    assert.equal(spaceProbe.diyClicks, 2, 'keyboard-focused DIY button must keep native Space activation');
    assert.equal(spaceProbe.diy, false);

    // The capture-phase Space route must preempt inline onkeydown handlers on
    // pointer-focused controls, while pointer-focused native inputs (checkbox,
    // range) must no longer be mistaken for text-entry fields.
    await realClick('#space-hotkey-inline-probe');
    assert.equal(await evaluate('document.activeElement && document.activeElement.id'), 'space-hotkey-inline-probe');
    await dispatchSpace();
    spaceProbe = await evaluate(`({
      plays: window.__spaceHotkeyProbe.plays,
      inlineClicks: window.__spaceHotkeyProbe.inlineClicks,
      inlineSpace: window.__spaceHotkeyProbe.inlineSpace
    })`);
    assert.equal(spaceProbe.plays, 2);
    assert.equal(spaceProbe.inlineClicks, 1, 'Space must not click the pointer-focused inline button');
    assert.equal(spaceProbe.inlineSpace, 0, 'the inline onkeydown must not run before the global Space hotkey');

    await realClick('#space-hotkey-checkbox-probe');
    assert.equal(await evaluate('document.getElementById("space-hotkey-checkbox-probe").checked'), true);
    await dispatchSpace();
    spaceProbe = await evaluate(`({
      plays: window.__spaceHotkeyProbe.plays,
      checked: document.getElementById('space-hotkey-checkbox-probe').checked
    })`);
    assert.equal(spaceProbe.plays, 3, 'Space after pointer-focusing a checkbox must play/pause');
    assert.equal(spaceProbe.checked, true, 'Space must not toggle the pointer-focused checkbox');

    await realClick('#space-hotkey-range-probe');
    const rangeValue = await evaluate('document.getElementById("space-hotkey-range-probe").value');
    await dispatchSpace();
    spaceProbe = await evaluate(`({
      plays: window.__spaceHotkeyProbe.plays,
      range: document.getElementById('space-hotkey-range-probe').value
    })`);
    assert.equal(spaceProbe.plays, 4, 'Space after pointer-focusing a range input must play/pause');
    assert.equal(spaceProbe.range, rangeValue, 'Space must not alter the pointer-focused range input');

    await realClick('#space-hotkey-text-probe');
    await evaluate(`(() => {
      const input = document.getElementById('space-hotkey-text-probe');
      input.value = 'a';
      input.setSelectionRange(1, 1);
    })()`);
    await dispatchSpace();
    spaceProbe = await evaluate(`({
      plays: window.__spaceHotkeyProbe.plays,
      value: document.getElementById('space-hotkey-text-probe').value
    })`);
    assert.equal(spaceProbe.plays, 4, 'text entry must keep Space for typing instead of playback');
    assert.equal(spaceProbe.value, 'a ', 'Space must still insert a space into a focused text input');

    await evaluate(`(() => {
      const p = window.__spaceHotkeyProbe;
      const diy = document.getElementById('diy-mode-btn');
      if (p && p.diyListener) diy.removeEventListener('click', p.diyListener);
      if (p && p.originalTogglePlay) togglePlay = p.originalTogglePlay;
      const host = document.getElementById('space-hotkey-qa-probe');
      if (host) host.remove();
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
      delete window.__spaceHotkeyProbe;
      if (!!diyPlayerMode) toggleDiyMode();
    })()`);

    assert.match(await evaluate('document.body.className'), /desktop-shell/);
    assert.equal(
      await evaluate('typeof fx === "object" ? fx.desktopLyricsClickThrough : "missing"'),
      true,
      'a 1.3.2 autosave must migrate to the locked-by-default desktop lyrics window',
    );
    assert.equal(
      await evaluate('typeof fx === "object" ? Math.round(Number(fx.desktopLyricsY) * 100) : "missing"'),
      24,
      'the lock migration must not reset unrelated desktop lyrics settings',
    );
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
    assert.equal(
      await evaluate('fetch("/api/__csrf_probe", { method:"POST", headers:{"Content-Type":"application/json"}, body:"{}" }).then(r => r.status)'),
      404,
      'a same-origin browser POST must pass the write-origin gate and reach route dispatch',
    );

    await click('#user-btn');
    await sleep(600);
    assert.equal(await evaluate('document.getElementById("login-modal").classList.contains("show")'), true);
    assert.deepEqual(
      (await evaluate('[...document.querySelectorAll("#login-modal button[data-login-provider]")].map((node) => node.id).filter(Boolean)')).sort(),
      ['login-provider-netease', 'login-provider-qq', 'login-provider-kugou'].sort()
    );
    await click('#login-modal .login-panel-close');
    await sleep(250);

    assert.equal(await evaluate('document.body.classList.contains("immersive-mode")'), false);
    await pressH();
    await waitFor(
      () => evaluate('document.body.classList.contains("immersive-mode")'),
      2000,
      'immersive mode on',
    );
    await pressH();
    await waitFor(
      () => evaluate('!document.body.classList.contains("immersive-mode")'),
      2000,
      'immersive mode off',
    );

    // The beat analyser runs MusicTempo in a worker created from a Blob URL and
    // loads the vendored script through importScripts. Any CSP change that
    // blocks that path silently downgrades every track to the energy heuristic,
    // so prove the real round-trip instead of only checking the header.
    const workerProbe = JSON.parse(await evaluate(`(async () => {
      try {
        const worker = new Worker(getMusicTempoWorkerUrl());
        const sampleRate = 22050;
        const mono = new Float32Array(sampleRate * 4);
        for (let i = 0; i < mono.length; i += 1) {
          const phase = (i / sampleRate) % (60 / 140);
          mono[i] = phase < 0.02 ? Math.sin(2 * Math.PI * 1200 * i / sampleRate) * 0.8 : 0;
        }
        const result = await new Promise((resolve) => {
          const timer = setTimeout(() => resolve({ ok: false, error: 'TIMEOUT' }), 20000);
          worker.onmessage = (event) => { clearTimeout(timer); resolve(event.data || {}); };
          worker.onerror = (event) => { clearTimeout(timer); resolve({ ok: false, error: String(event && event.message || 'WORKER_ERROR') }); };
          worker.postMessage({ mono: mono.buffer, sampleRate, scriptUrl: location.origin + '/vendor/music-tempo.min.js' }, [mono.buffer]);
        });
        worker.terminate();
        return JSON.stringify(result);
      } catch (error) {
        return JSON.stringify({ ok: false, error: String(error && error.message || error) });
      }
    })()`));
    assert.equal(workerProbe.ok, true, 'beat analyser worker failed: ' + workerProbe.error);
    assert.ok(Array.isArray(workerProbe.beats) && workerProbe.beats.length > 0, 'worker returned no beats: ' + JSON.stringify(workerProbe).slice(0, 200));
    assert.ok(workerProbe.tempo > 100 && workerProbe.tempo < 180, 'worker tempo out of range: ' + workerProbe.tempo);

    // Media keys must be handed over to the Windows media session; keeping the
    // global shortcuts would keep stealing them from every other player.
    const mediaSession = await evaluate(`(async () => {
      const supported = typeof mediaSessionSupported === 'function' && mediaSessionSupported();
      const handover = await window.desktopWindow.reportMediaSessionSupport(supported);
      return {
        supported,
        ok: !!(handover && handover.ok),
        registeredMediaKeys: handover && handover.registeredMediaKeys,
      };
    })()`);
    assert.equal(mediaSession.supported, true, 'the page must expose a navigator.mediaSession bridge');
    assert.equal(mediaSession.ok, true, 'the renderer could not report media session support');
    assert.deepEqual(mediaSession.registeredMediaKeys, [], 'global media-key shortcuts are still registered');

    await click('#disclaimer-btn');
    await sleep(350);
    assert.equal(await evaluate('document.getElementById("disclaimer-modal").classList.contains("show")'), true);
    assert.match(await evaluate('document.querySelector("#disclaimer-modal .disclaimer-list").innerText'), /免费使用/);
    const disclaimerSpace = await evaluate(`({
      focusedAccept: !!(document.activeElement && document.activeElement.classList.contains('disclaimer-accept-btn')),
      yields: shouldYieldSpaceToFocusedControl(document.activeElement),
      plays: window.__spaceHotkeyProbe ? window.__spaceHotkeyProbe.plays : -1
    })`);
    assert.equal(disclaimerSpace.focusedAccept, true, 'opening the disclaimer focuses its accept button');
    assert.equal(disclaimerSpace.yields, true, 'a dialog button owns Space even when the dialog was opened with the mouse');
    await dispatchSpace();
    await sleep(250);
    assert.equal(await evaluate('document.getElementById("disclaimer-modal").classList.contains("show")'), false, 'Space activates the focused disclaimer button');
    assert.equal(await evaluate('window.__spaceHotkeyProbe ? window.__spaceHotkeyProbe.plays : -1'), disclaimerSpace.plays, 'Space inside the disclaimer must not toggle background playback');

    // Background media must live in IndexedDB by id; autosave only references
    // that id instead of duplicating a base64 data URL into localStorage/disk.
    const backgroundProbe = JSON.parse(await evaluate(`(async () => {
      try {
        const id = 'qa-bg-idb-image';
        const canvas = document.createElement('canvas');
        canvas.width = 8;
        canvas.height = 8;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffcc00';
        ctx.fillRect(0, 0, 8, 8);
        const dataUrl = canvas.toDataURL('image/png');
        const blob = customBackgroundDataUrlToBlob(dataUrl);
        await putCustomBackgroundBlob(id, blob, { name: 'qa.png', mime: 'image/png', size: blob.size });
        await putCustomBackgroundBlob('qa-bg-orphan', blob, { name: 'orphan.png', mime: 'image/png', size: blob.size });
        setCustomBackgroundMedia({ type: 'image', id: id, name: 'qa.png', mime: 'image/png', size: blob.size });
        await garbageCollectCustomBackgroundBlobs();
        const orphanAfterCleanup = await getCustomBackgroundBlob('qa-bg-orphan');
        const currentAfterCleanup = await getCustomBackgroundBlob(id);
        await new Promise(function (resolve) { setTimeout(resolve, 400); });
        let payload = {};
        try { payload = JSON.parse(localStorage.getItem('minetune-current-fx-autosave-v1') || '{}'); } catch (_) { }
        const stored = payload && payload.backgroundMedia;
        const firstResolved = customBgImageObjectId === id && /^blob:/.test(customBgImageObjectUrl);
        beginCustomBackgroundRuntimeFallback();
        setCustomBackgroundMedia({
          type: 'image',
          src: dataUrl,
          name: 'runtime.png',
          mime: 'image/png',
          size: blob.size,
          runtimeOnly: true,
        });
        await new Promise(function (resolve) { setTimeout(resolve, 250); });
        let runtimePayload = {};
        try { runtimePayload = JSON.parse(localStorage.getItem('minetune-current-fx-autosave-v1') || '{}'); } catch (_) { }
        const runtimeStored = runtimePayload && runtimePayload.backgroundMedia;
        const runtimeActive = !!(fx.backgroundMedia && fx.backgroundMedia.runtimeOnly === true && fx.backgroundMedia.src === dataUrl);
        setCustomBackgroundMedia({ type: 'image', id: id, name: 'qa.png', mime: 'image/png', size: blob.size });
        releaseCustomBackgroundImageCache();
        applyCustomBackground();
        await new Promise(function (resolve) { setTimeout(resolve, 400); });
        const secondResolved = customBgImageObjectId === id && /^blob:/.test(customBgImageObjectUrl);
        const layer = document.getElementById('custom-bg');
        const cssImage = layer ? layer.style.getPropertyValue('--custom-bg-image') : '';
        return JSON.stringify({
          firstResolved: firstResolved,
          secondResolved: secondResolved,
          orphanDeleted: !orphanAfterCleanup,
          currentKept: !!currentAfterCleanup,
          storedType: stored && stored.type,
          storedId: stored && stored.id,
          storedHasSrc: !!(stored && stored.src),
          hasDataImage: /data:image/i.test(JSON.stringify(payload)),
          runtimeActive: runtimeActive,
          runtimeStoredId: runtimeStored && runtimeStored.id,
          runtimeHasDataImage: /data:image/i.test(JSON.stringify(runtimePayload)),
          cssBlob: /blob:/.test(cssImage),
        });
      } catch (error) {
        return JSON.stringify({ error: String(error && error.stack || error) });
      }
    })()`));
    assert.equal(backgroundProbe.error, undefined, 'background IDB probe failed: ' + backgroundProbe.error);
    assert.equal(backgroundProbe.firstResolved, true, 'uploaded image reference must resolve from IndexedDB');
    assert.equal(backgroundProbe.secondResolved, true, 'image reference must resolve again after cache release');
    assert.equal(backgroundProbe.orphanDeleted, true, 'IDB maintenance must remove unreferenced background blobs');
    assert.equal(backgroundProbe.currentKept, true, 'IDB maintenance must keep the active background blob');
    assert.equal(backgroundProbe.storedType, 'image');
    assert.equal(backgroundProbe.storedId, 'qa-bg-idb-image');
    assert.equal(backgroundProbe.storedHasSrc, false, 'autosave must reference the image without embedding its data URL');
    assert.equal(backgroundProbe.hasDataImage, false, 'autosave must not contain a base64 background media payload');
    assert.equal(backgroundProbe.runtimeActive, true, 'a failed-persistence upload may still render for the current session');
    assert.equal(backgroundProbe.runtimeStoredId, 'qa-bg-idb-image', 'a runtime-only upload must keep the last durable background reference');
    assert.equal(backgroundProbe.runtimeHasDataImage, false, 'a runtime-only upload must not write its data URL into autosave');
    assert.equal(backgroundProbe.cssBlob, true, 'the background layer must use the resolved blob URL');

    // Large custom lyric fonts must live in IndexedDB; localStorage only keeps
    // a tiny metadata index so a restart does not hit its much smaller quota.
    const fontProbe = JSON.parse(await evaluate(`(async () => {
      try {
        const previous = customLyricFonts.slice();
        const record = {
          id: 'qa-font-idb',
          name: 'QA Font',
          family: 'MineTuneCustomLyricFont-qafontidb',
          dataUrl: 'data:font/ttf;base64,AAAA',
          size: 3,
          savedAt: Date.now(),
        };
        customLyricFonts = [record];
        const saved = await saveCustomLyricFonts();
        const legacyGone = localStorage.getItem(CUSTOM_LYRIC_FONT_STORE_KEY) === null;
        const indexRaw = localStorage.getItem(CUSTOM_LYRIC_FONT_INDEX_KEY) || '[]';
        customLyricFonts = [];
        await hydrateCustomLyricFontsFromIndexedDb();
        const hydrated = (customLyricFonts || []).find(function (font) { return font && font.id === 'qa-font-idb'; });
        const result = {
          saved: saved === true,
          legacyGone: legacyGone,
          indexHasData: /data:font/i.test(indexRaw),
          hydrated: !!(hydrated && hydrated.dataUrl === record.dataUrl),
        };
        customLyricFonts = previous;
        await saveCustomLyricFonts();
        return JSON.stringify(result);
      } catch (error) {
        return JSON.stringify({ error: String(error && error.stack || error) });
      }
    })()`));
    assert.equal(fontProbe.error, undefined, 'lyric font IDB probe failed: ' + fontProbe.error);
    assert.equal(fontProbe.saved, true, 'a font upload must persist to IndexedDB');
    assert.equal(fontProbe.legacyGone, true, 'the legacy localStorage font blob must be removed after migration');
    assert.equal(fontProbe.indexHasData, false, 'the localStorage index must not contain font data URLs');
    assert.equal(fontProbe.hydrated, true, 'the saved font payload must be restored from IndexedDB');

    const unexpected = exceptions.filter((text) => text && !/Failed to construct 'URL'/.test(text));
    assert.deepEqual(unexpected, [], 'renderer exceptions: ' + unexpected.join('\n'));
    console.log('[e2e] startup, API auth, login graph, H immersive, beat worker, disclaimer: OK');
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
