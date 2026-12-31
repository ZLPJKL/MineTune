'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function listJsFiles(directory) {
  const output = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) output.push(...listJsFiles(target));
    else if (entry.name.endsWith('.js')) output.push(target);
  }
  return output;
}

test('HTML escaping is safe in both text and quoted attribute contexts', () => {
  const source = read('public/js/modules/05-playback/00-api-quality-output.js');
  const start = source.indexOf('function escHtml(');
  const end = source.indexOf('\nfunction ', start + 10);
  assert.ok(start >= 0 && end > start);
  const context = vm.createContext({});
  vm.runInContext(source.slice(start, end) + '\nthis.escHtml = escHtml;', context);
  assert.equal(
    context.escHtml(`<img src="x" onerror='a&b'>`),
    '&lt;img src=&quot;x&quot; onerror=&#39;a&amp;b&#39;&gt;'
  );
  assert.equal(context.escHtml(null), '');
});

test('all innerHTML cover image sources pass through HTML escaping', () => {
  const offenders = [];
  for (const file of listJsFiles(path.join(root, 'public', 'js', 'modules'))) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, index) => {
      const img = line.indexOf('<img');
      if (img < 0) return;
      const marker = `src="' +`;
      const start = line.indexOf(marker, img);
      if (start < 0) return;
      const expression = line.slice(start + marker.length).trimStart();
      if (!expression.startsWith('escHtml(')) {
        offenders.push(path.relative(root, file) + ':' + (index + 1));
      }
    });
  }
  assert.deepEqual(offenders, [], 'cover URLs must be escaped before entering HTML attributes');
});

test('the main window is sandboxed and clipboard access stays behind trusted main-process IPC', () => {
  const main = read('desktop/main.js');
  const preload = read('desktop/preload.js');
  const mainWindow = main.slice(main.indexOf('async function createWindowOnce()'));
  assert.match(mainWindow, /preload: path\.join\(__dirname, 'preload\.js'\),[\s\S]{0,180}sandbox: true/);
  assert.match(preload, /const \{ contextBridge, ipcRenderer, webUtils \} = require\('electron'\)/);
  assert.match(preload, /copyText: \(text\) => ipcRenderer\.invoke\('minetune-clipboard-write-text'/);
  assert.match(preload, /readText: \(\) => ipcRenderer\.invoke\('minetune-clipboard-read-text'\)/);
  const readHandler = main.slice(
    main.indexOf("ipcMain.handle('minetune-clipboard-read-text'"),
    main.indexOf("ipcMain.handle('minetune-clipboard-read-text'") + 500
  );
  assert.match(readHandler, /isTrustedMainWindowIpc\(event\)/);
});

test('the unused plaintext IP lookup endpoint is removed', () => {
  const server = read('server.js');
  assert.doesNotMatch(server, /ip-api\.com|weather\/ip-location|fetchIpWeatherLocation/);
});

test('login cookie export requires a main-process warning confirmation and describes plaintext storage', () => {
  const main = read('desktop/main.js');
  const flow = read('public/js/modules/08-account/03-login-modal-flows.js');
  const start = main.indexOf("ipcMain.handle('minetune-export-login-cookie'");
  const handler = main.slice(start, main.indexOf("ipcMain.handle('minetune-clipboard-write-text'", start));
  assert.match(handler, /dialog\.showMessageBox\(owner,/);
  assert.match(handler, /buttons: \['取消', '仍要导出'\]/);
  assert.match(handler, /confirmation\.response !== 1/);
  assert.match(handler, /未加密的明文/);
  assert.match(flow, /内容为未加密明文/);
});

test('login refreshes reject stale responses and direct login/logout actions invalidate in-flight probes', () => {
  const status = read('public/js/modules/08-account/02-login-status.js');
  const flows = read('public/js/modules/08-account/03-login-modal-flows.js');
  const logout = read('public/js/modules/08-account/04-user-modal-logout.js');
  assert.match(status, /function beginLoginStatusRefresh\(provider\)/);
  assert.match(status, /function invalidateLoginStatusRefresh\(provider\)/);
  assert.match(status, /var refreshSequence = beginLoginStatusRefresh\('netease'\)[\s\S]{0,400}isLoginStatusRefreshCurrent\('netease', refreshSequence\)/);
  assert.match(status, /var refreshSequence = beginLoginStatusRefresh\('qq'\)[\s\S]{0,400}isLoginStatusRefreshCurrent\('qq', refreshSequence\)/);
  assert.match(status, /var refreshSequence = beginLoginStatusRefresh\('kugou'\)[\s\S]{0,400}isLoginStatusRefreshCurrent\('kugou', refreshSequence\)/);
  assert.match(flows, /checkedQrKey[\s\S]{0,500}qrKey !== checkedQrKey/);
  assert.match(flows, /invalidateLoginStatusRefresh\('netease'\)/);
  assert.match(flows, /invalidateLoginStatusRefresh\('qq'\)/);
  assert.match(flows, /invalidateLoginStatusRefresh\('kugou'\)/);
  assert.match(logout, /invalidateLoginStatusRefresh\('qq'\)/);
  assert.match(logout, /invalidateLoginStatusRefresh\('kugou'\)/);
  assert.match(logout, /invalidateLoginStatusRefresh\('netease'\)/);
});

test('large custom lyric fonts persist through IndexedDB with a small localStorage index', () => {
  const stores = read('public/js/modules/00-state/00-core-stores.js');
  const fonts = read('public/js/modules/02-visual/05-lyrics-fonts-texture.js');
  assert.match(stores, /CUSTOM_LYRIC_FONT_INDEX_KEY/);
  assert.match(stores, /hydrateCustomLyricFontsFromIndexedDb\(\)/);
  assert.match(fonts, /window\.indexedDB\.open\(CUSTOM_LYRIC_FONT_DB_NAME, 1\)/);
  assert.match(fonts, /function customLyricFontIndexRecords\(records\)[\s\S]{0,520}savedAt: base\.savedAt/);
  assert.doesNotMatch(
    fonts.slice(fonts.indexOf('function customLyricFontIndexRecords'), fonts.indexOf('function writeCustomLyricFontIndex')),
    /dataUrl/
  );
  assert.match(fonts, /async function saveCustomLyricFonts\(\)/);
});

test('dependency floor keeps Electron on a supported release and removes known audit findings', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.match(pkg.devDependencies.electron, /\^45\./);
  assert.equal(pkg.overrides['node-forge'], '1.7.0');
  assert.ok(Number(lock.packages['node_modules/electron'].version.split('.')[0]) >= 45);
  assert.equal(lock.packages['node_modules/node-forge'].version, '1.7.0');
});
