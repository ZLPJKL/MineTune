'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

test('source switches restore the old queue slot only for the still-current attempt', () => {
  const source = read('public/js/modules/05-playback/07-search.js');
  assert.match(source, /switchAttempt:\s*0/);
  assert.match(source, /var switchAttempt = \+\+controlSourceSwitcherState\.switchAttempt/);
  assert.match(source, /currentIdx !== targetIndex\s*\|\|\s*playQueue\[targetIndex\] !== song/);
  assert.match(source, /switchAttempt === controlSourceSwitcherState\.switchAttempt/);
  assert.match(source, /playQueue\[targetIndex\] === match/);
  assert.match(source, /requestId === controlSourceSwitcherState\.requestId\) \{\s*controlSourceSwitcherState\.loading = false/);
});

test('provider logout cleanup is scoped instead of resetting every catalog sync', () => {
  const panel = read('public/js/modules/06-lyrics/01-playlist-panel-shell.js');
  assert.match(panel, /function resetPlaylistCatalogProviderState\(provider, reason\)/);
  assert.match(panel, /playlistCatalogSyncState\.providers\[provider\] !== state/);
  const status = read('public/js/modules/08-account/02-login-status.js');
  assert.match(status, /var hadLogin = !!\(prevLogged \|\| qqLoginWasLoggedIn\)/);
  assert.match(status, /var hadLogin = !!\(prevLogged \|\| qishuiLoginWasLoggedIn\)/);
  assert.match(status, /resetPlaylistCatalogProviderState\('qishui', 'qishui-status-logged-out'\)/);
  const logout = read('public/js/modules/08-account/04-user-modal-logout.js');
  assert.match(logout, /resetPlaylistCatalogProviderState\('qq', 'qq-logout'\)/);
});

test('autosave keeps the startup cache and synchronous local mirror', () => {
  const source = read('public/js/modules/02-visual/04-visual-settings-persistence.js');
  assert.match(source, /typeof currentFxAutosaveStorageCache === 'undefined'/);
  assert.match(source, /typeof currentFxAutosaveStorageCacheReady === 'undefined'/);
  assert.doesNotMatch(source, /currentFxAutosaveLocalTimer|queueCurrentFxAutosaveLocalWrite/);
  assert.match(source, /var localOk = writeCurrentFxAutosaveLocalNow\(payload\)/);
  assert.match(source, /backgroundImage: saveBackgroundImage/);
  assert.match(source, /backgroundImage: savedBgAlbumCover/);
});

test('local DJ analysis keeps a 10 ms minimum-resolution hop at 16 kHz', () => {
  const source = read('public/js/modules/03-beat/02-podcast-dj-analysis.js');
  assert.match(source, /Math\.max\(80, Math\.round\(sr \* desiredHopSec\)\)/);
  assert.doesNotMatch(source, /Math\.max\(256, Math\.round\(sr \* desiredHopSec\)\)/);
});

test('login routes expose credential-save failures to the renderer', () => {
  const server = read('server.js');
  const ui = read('public/js/modules/08-account/03-login-modal-flows.js');
  assert.match(server, /options\.forceCookie && !qqCookie/, 'a failed QQ save must not reload the old file over the live session');
  assert.doesNotMatch(server, /getQQLoginInfo\(\{ forceVip: true, forceCookie: true \}\)/);
  assert.match(server, /const qishuiCookieSaved = saveQishuiCookie\(cookie\) === true/);
  assert.match(server, /const qqCookieSaved = saveQQCookie\(normalized\) === true/);
  assert.match(server, /const neteaseCookieSaved = saveCookie\(normalized\) === true/);
  assert.match(server, /saved: qishuiCookieSaved/);
  assert.match(server, /saved: qqCookieSaved/);
  assert.match(ui, /var qishuiPersistWarning = result\.saved === false/);
  assert.match(ui, /var persistWarning = !isKugou && info\.saved === false/);
  assert.match(ui, /var neteaseQrPersistWarning = r\.saved === false/);
  assert.match(ui, /var neteaseWebPersistWarning = info\.saved === false/);
  assert.match(ui, /var qqWebPersistWarning = info\.saved === false/);
});

test('the application menu keeps window and view shortcuts without restore/devtools', () => {
  const main = read('desktop/main.js');
  assert.match(main, /label: '窗口'/);
  assert.match(main, /accelerator: 'CmdOrCtrl\+W'/);
  assert.match(main, /accelerator: 'CmdOrCtrl\+M'/);
  assert.match(main, /armMainWindowMinimizeIntent\(target, 'menu-minimize'\)/, 'menu minimize must arm the recovery guard');
  assert.match(main, /label: '视图'/);
  assert.match(main, /role: 'resetZoom'/);
  assert.match(main, /role: 'togglefullscreen'/);
  assert.doesNotMatch(main, /role: 'toggleDevTools'/);
  assert.doesNotMatch(main, /role: 'reload'/);
});
