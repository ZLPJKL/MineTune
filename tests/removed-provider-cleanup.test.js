'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'desktop', 'main.js'), 'utf8');

test('upgrade cleanup deletes removed Qishui credential and QR files without touching other data', (t) => {
  const sandboxRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-removed-provider-cleanup-'));
  t.after(() => fs.rmSync(sandboxRoot, { recursive: true, force: true }));
  const stable = path.join(sandboxRoot, 'stable');
  const appRoot = path.join(sandboxRoot, 'app');
  const sessionData = path.join(sandboxRoot, 'session');
  for (const directory of [stable, path.join(appRoot, 'desktop'), sessionData]) fs.mkdirSync(directory, { recursive: true });
  const removedNames = [
    '.qishui-cookie',
    '.qishui-token',
    '.qishui-oauth.json',
    '.qishui-qr-identity.json',
    '.qishui-qr-login.json',
    'qishui-oauth.json',
  ];
  for (const name of removedNames) fs.writeFileSync(path.join(stable, name), 'legacy');
  fs.mkdirSync(path.join(stable, '.qishui-extra'));
  fs.writeFileSync(path.join(stable, '.qishui-extra', 'nested'), 'legacy');
  fs.writeFileSync(path.join(stable, 'keep.txt'), 'keep');
  fs.writeFileSync(path.join(stable, 'qishui-notes.txt'), 'keep');
  fs.writeFileSync(path.join(appRoot, '.qishui-cookie'), 'legacy-root-copy');
  fs.writeFileSync(path.join(sessionData, '.qishui-token'), 'legacy-session-copy');

  const start = main.indexOf('function removeQishuiUserDataFiles() {');
  const end = main.indexOf('async function cleanupRemovedQishuiData() {', start);
  assert.ok(start > 0 && end > start, 'expected removeQishuiUserDataFiles()');
  const context = vm.createContext({
    fs,
    path,
    console,
    STABLE_USER_DATA_PATH: stable,
    __dirname: path.join(appRoot, 'desktop'),
    chromiumSessionDataPath: () => sessionData,
    cacheSettings: {},
  });
  vm.runInContext(main.slice(start, end) + '\nglobalThis.removeFiles = removeQishuiUserDataFiles;', context);
  assert.equal(context.removeFiles(), removedNames.length + 3);
  for (const name of removedNames) assert.equal(fs.existsSync(path.join(stable, name)), false, name);
  assert.equal(fs.existsSync(path.join(stable, '.qishui-extra')), false);
  assert.equal(fs.existsSync(path.join(appRoot, '.qishui-cookie')), false);
  assert.equal(fs.existsSync(path.join(sessionData, '.qishui-token')), false);
  assert.equal(fs.readFileSync(path.join(stable, 'keep.txt'), 'utf8'), 'keep');
  assert.equal(fs.readFileSync(path.join(stable, 'qishui-notes.txt'), 'utf8'), 'keep');
});

test('upgrade startup clears the removed Qishui auth session before credential migration', () => {
  assert.match(main, /function cleanupRemovedQishuiData\(\)/);
  assert.match(main, /session\.fromPartition\('persist:minetune-qishui-auth-v6'\)/);
  assert.match(main, /storages: \['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'\]/);
  const startup = main.slice(main.indexOf('async function ensureLocalServerStarted'));
  const cleanupAt = startup.indexOf('await cleanupRemovedQishuiData();');
  const migrateAt = startup.indexOf('migrateLegacyAuthStorage();');
  assert.ok(cleanupAt > 0, 'startup must await removed-provider cleanup');
  assert.ok(migrateAt > cleanupAt, 'cleanup must run before legacy credential migration');
});
