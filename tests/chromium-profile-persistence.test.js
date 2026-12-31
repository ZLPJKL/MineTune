'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'desktop', 'main.js'), 'utf8');
const installer = fs.readFileSync(path.join(root, 'build', 'installer.nsh'), 'utf8');

function profileMigrationContext(tempRoot, cacheRoot) {
  const stable = path.join(tempRoot, 'stable');
  const start = main.indexOf('function chromiumSessionDataPath() {');
  const end = main.indexOf('function readCacheSettings() {', start);
  assert.ok(start > 0 && end > start);
  const context = vm.createContext({
    path,
    fs,
    console,
    STABLE_USER_DATA_PATH: stable,
    CHROMIUM_PROFILE_DIR_NAME: 'chromium-profile',
    APP_NAME: 'MineTune',
    cacheSettings: { chromiumPath: path.join(cacheRoot, 'chromium') },
    INITIAL_CACHE_SETTINGS: { chromiumPath: path.join(cacheRoot, 'chromium') },
    normalizeCacheSettings: () => ({ chromiumPath: path.join(cacheRoot, 'chromium') }),
  });
  vm.runInContext(
    main.slice(start, end) + '\nthis.profilePath = chromiumSessionDataPath; this.migrate = migrateLegacyChromiumSessionData;',
    context,
  );
  return context;
}

function writeLegacyProfile(profileRoot) {
  fs.mkdirSync(path.join(profileRoot, 'Local Storage', 'leveldb'), { recursive: true });
  fs.mkdirSync(path.join(profileRoot, 'Network'), { recursive: true });
  fs.writeFileSync(path.join(profileRoot, 'Local State'), 'synthetic-os-crypt-key', 'utf8');
  fs.writeFileSync(path.join(profileRoot, 'Local Storage', 'leveldb', '000.log'), 'disclaimer-accepted', 'utf8');
  fs.writeFileSync(path.join(profileRoot, 'Network', 'Cookies'), 'synthetic-cookies', 'utf8');
  fs.writeFileSync(path.join(profileRoot, 'Preferences'), '{}', 'utf8');
}

test('Chromium sessionData lives under stable userData and is independent from the cache root', (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-profile-path-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const context = profileMigrationContext(tempRoot, path.join(tempRoot, 'cache-a'));
  assert.equal(context.profilePath(), path.join(tempRoot, 'stable', 'chromium-profile'));
  context.cacheSettings = { chromiumPath: path.join(tempRoot, 'cache-b', 'chromium') };
  assert.equal(context.profilePath(), path.join(tempRoot, 'stable', 'chromium-profile'));
  assert.equal(JSON.stringify(context.cacheSettings), JSON.stringify({ chromiumPath: path.join(tempRoot, 'cache-b', 'chromium') }));
});

test('legacy Chromium profile is moved into stable userData with its safeStorage key and localStorage', (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-profile-move-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const cacheRoot = path.join(tempRoot, 'cache');
  const legacyProfile = path.join(cacheRoot, 'chromium', 'MineTune');
  writeLegacyProfile(legacyProfile);
  const context = profileMigrationContext(tempRoot, cacheRoot);

  assert.equal(context.migrate(), true);
  const target = context.profilePath();
  assert.equal(fs.readFileSync(path.join(target, 'Local State'), 'utf8'), 'synthetic-os-crypt-key');
  assert.equal(fs.readFileSync(path.join(target, 'Local Storage', 'leveldb', '000.log'), 'utf8'), 'disclaimer-accepted');
  assert.equal(fs.readFileSync(path.join(target, 'Network', 'Cookies'), 'utf8'), 'synthetic-cookies');
  assert.equal(fs.existsSync(path.join(legacyProfile, 'Local State')), false);
  assert.equal(context.migrate(), false);
});

test('legacy Chromium profile copy fallback preserves the key when the profile directory is not empty', (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-profile-copy-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const cacheRoot = path.join(tempRoot, 'cache');
  const legacyProfile = path.join(cacheRoot, 'chromium', 'MineTune');
  writeLegacyProfile(legacyProfile);
  const context = profileMigrationContext(tempRoot, cacheRoot);
  fs.mkdirSync(context.profilePath(), { recursive: true });

  assert.equal(context.migrate(), true);
  assert.equal(fs.readFileSync(path.join(context.profilePath(), 'Local State'), 'utf8'), 'synthetic-os-crypt-key');
  assert.equal(fs.readFileSync(path.join(context.profilePath(), 'Local Storage', 'leveldb', '000.log'), 'utf8'), 'disclaimer-accepted');
});

test('Chromium profile migration runs only after the single-instance lock and before app ready', () => {
  const startup = main.slice(main.indexOf('let cacheSettings = INITIAL_CACHE_SETTINGS;'));
  const lockAt = startup.indexOf('const gotSingleInstanceLock = app.requestSingleInstanceLock();');
  const migrateAt = startup.indexOf('migrateLegacyChromiumSessionData();', lockAt);
  const readyAt = startup.indexOf('app.whenReady().then(async () => {', migrateAt);
  const setSessionAt = startup.indexOf("app.setPath('sessionData', chromiumSessionDataPath());");
  assert.ok(lockAt > 0 && migrateAt > lockAt, 'only the lock-owning instance may migrate the legacy Chromium profile');
  assert.ok(readyAt > migrateAt, 'migration must happen before the app is ready to use sessionData');
  assert.ok(setSessionAt > 0 && setSessionAt < lockAt);
  const beforeLock = startup.slice(0, lockAt);
  assert.doesNotMatch(beforeLock, /^\s*migrateLegacyChromiumSessionData\(\);/m, 'do not migrate before the single-instance lock');
  assert.doesNotMatch(startup, /app\.setPath\('sessionData', chromiumSessionDataPath\(cacheSettings\)\)/);
  assert.match(main, /const CHROMIUM_PROFILE_DIR_NAME = 'chromium-profile'/);
});

test('a partial Chromium profile copy retries nested missing files without overwriting existing data', (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-profile-resume-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const cacheRoot = path.join(tempRoot, 'cache');
  const legacyProfile = path.join(cacheRoot, 'chromium', 'MineTune');
  writeLegacyProfile(legacyProfile);
  const context = profileMigrationContext(tempRoot, cacheRoot);
  const target = context.profilePath();
  fs.mkdirSync(path.join(target, 'Local Storage', 'leveldb'), { recursive: true });
  fs.writeFileSync(path.join(target, 'Local State'), 'current-stable-key', 'utf8');
  assert.equal(context.migrate(), true);
  assert.equal(fs.readFileSync(path.join(target, 'Local State'), 'utf8'), 'current-stable-key');
  assert.equal(fs.readFileSync(path.join(target, 'Local Storage', 'leveldb', '000.log'), 'utf8'), 'disclaimer-accepted');
  assert.equal(fs.readFileSync(path.join(target, 'Network', 'Cookies'), 'utf8'), 'synthetic-cookies');
  assert.equal(context.migrate(), false, 'a complete copy has nothing left to migrate');
});

function embeddedProfilePreservationScript() {
  const start = installer.indexOf('Function MineTunePreserveLegacyChromiumProfile');
  const end = installer.indexOf('FunctionEnd', start);
  assert.ok(start > 0 && end > start, 'installer must define a profile preservation helper');
  const lines = installer.slice(start, end).split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('FileWrite $9 "'))
    .map((line) => {
      const match = /^FileWrite \$9 "(.*)"$/.exec(line);
      assert.ok(match, 'unexpected installer script line: ' + line);
      return match[1];
    });
  assert.ok(lines.length > 20);
  return lines.join('\n')
    .replace(/\$\\r\$\\n/g, '\n')
    .replace(/\$\$/g, '$')
    .replace(/\$\{MINETUNE_INSTALL_DIR_NAME\}/g, 'MineTune');
}

test('installer preserves the legacy Chromium profile after closing the old app and before old uninstall cleanup', () => {
  const customInit = installer.slice(installer.indexOf('!macro customInit'), installer.indexOf('!macro customHeader'));
  assert.doesNotMatch(customInit, /MineTunePreserveLegacyChromiumProfile/, 'do not copy while the old app may still be running');
  const hookStart = installer.indexOf('!macro customCheckAppRunning');
  const hookEnd = installer.indexOf('!macroend', hookStart);
  assert.ok(hookStart > 0 && hookEnd > hookStart);
  const hook = installer.slice(hookStart, hookEnd);
  assert.match(hook, /!insertmacro _CHECK_APP_RUNNING/);
  assert.ok(hook.indexOf('_CHECK_APP_RUNNING') < hook.indexOf('Call MineTunePreserveLegacyChromiumProfile'));
  assert.ok(hook.indexOf('Call MineTuneRejectOtherRunningInstances') > hook.indexOf('_CHECK_APP_RUNNING'));
  assert.ok(hook.indexOf('Call MineTuneRejectOtherRunningInstances') < hook.indexOf('Call MineTunePreserveLegacyChromiumProfile'));
  assert.match(hook, /MineTuneProfilePreserveFailed == "1"[\s\S]*Quit/);
  const script = embeddedProfilePreservationScript();
  assert.match(script, /Local State/);
  assert.match(script, /Local Storage/);
  assert.match(script, /chromium-profile/);
  assert.match(script, /cache-settings\.json/);
  assert.match(script, /ErrorActionPreference = 'Stop'/);
  assert.match(script, /exit 1/);
  assert.doesNotMatch(script, /if \(Test-Path -LiteralPath \(Join-Path \$target 'Local State'\)\) \{ exit 0 \}/);
  assert.match(script, /Get-ChildItem -LiteralPath \$source -Recurse -Force -File -Name/);
  assert.match(script, /Join-Path \$source \$_/);
  assert.doesNotMatch(script, /\.FullName\.Substring/, 'relative paths must not depend on path alias normalization');
  const preserveFn = installer.slice(
    installer.indexOf('Function MineTunePreserveLegacyChromiumProfile'),
    installer.indexOf('!endif', installer.indexOf('Function MineTunePreserveLegacyChromiumProfile'))
  );
  assert.match(preserveFn, /IfErrors preserveProfileFailed/);
  assert.match(preserveFn, /preserveProfileFailed:\s*\r?\n\s*StrCpy \$MineTuneProfilePreserveFailed "1"/);
});

test('installer profile preservation script copies key/profile state and skips cache directories', {
  skip: process.platform !== 'win32',
}, (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-installer-profile-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const appData = path.join(tempRoot, 'appdata');
  const cacheRoot = path.join(tempRoot, '自定义缓存');
  const profile = path.join(cacheRoot, 'chromium', 'MineTune');
  fs.mkdirSync(path.join(appData, 'MineTune'), { recursive: true });
  writeLegacyProfile(profile);
  fs.mkdirSync(path.join(profile, 'Cache'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'Cache', 'huge-cache.bin'), 'should not be copied');
  fs.writeFileSync(path.join(appData, 'MineTune', 'cache-settings.json'), JSON.stringify({ rootPath: cacheRoot }));
  const scriptPath = path.join(tempRoot, 'preserve-profile.ps1');
  fs.writeFileSync(scriptPath, embeddedProfilePreservationScript(), 'utf8');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
    env: Object.assign({}, process.env, { APPDATA: appData }),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const target = path.join(appData, 'MineTune', 'chromium-profile');
  assert.equal(fs.readFileSync(path.join(target, 'Local State'), 'utf8'), 'synthetic-os-crypt-key');
  assert.equal(fs.readFileSync(path.join(target, 'Local Storage', 'leveldb', '000.log'), 'utf8'), 'disclaimer-accepted');
  assert.equal(fs.existsSync(path.join(target, 'Cache')), false);
});

test('installer finds the appData cache profile without a settings file', {
  skip: process.platform !== 'win32',
}, (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-installer-profile-default-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const appData = path.join(tempRoot, 'appdata');
  const appName = path.join(appData, 'MineTune');
  const noDriveLegacy = path.join(appName, 'cache', 'chromium', 'MineTune');
  fs.mkdirSync(noDriveLegacy, { recursive: true });
  writeLegacyProfile(noDriveLegacy);
  const scriptPath = path.join(tempRoot, 'preserve-profile.ps1');
  fs.writeFileSync(scriptPath, embeddedProfilePreservationScript(), 'utf8');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
    env: Object.assign({}, process.env, { APPDATA: appData }),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const target = path.join(appName, 'chromium-profile');
  assert.equal(fs.readFileSync(path.join(target, 'Local State'), 'utf8'), 'synthetic-os-crypt-key');
  assert.equal(fs.readFileSync(path.join(target, 'Local Storage', 'leveldb', '000.log'), 'utf8'), 'disclaimer-accepted');
});

test('installer fills missing nested profile files without overwriting the current stable key', {
  skip: process.platform !== 'win32',
}, (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-installer-profile-resume-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const appData = path.join(tempRoot, 'appdata');
  const profile = path.join(appData, 'MineTune', 'cache', 'chromium', 'MineTune');
  writeLegacyProfile(profile);
  const target = path.join(appData, 'MineTune', 'chromium-profile');
  fs.mkdirSync(path.join(target, 'Local Storage', 'leveldb'), { recursive: true });
  fs.writeFileSync(path.join(target, 'Local State'), 'current-stable-key', 'utf8');
  const scriptPath = path.join(tempRoot, 'preserve-profile.ps1');
  fs.writeFileSync(scriptPath, embeddedProfilePreservationScript(), 'utf8');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
    env: Object.assign({}, process.env, { APPDATA: appData }),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(target, 'Local State'), 'utf8'), 'current-stable-key');
  assert.equal(fs.readFileSync(path.join(target, 'Local Storage', 'leveldb', '000.log'), 'utf8'), 'disclaimer-accepted');
  assert.equal(fs.readFileSync(path.join(target, 'Network', 'Cookies'), 'utf8'), 'synthetic-cookies');
});
