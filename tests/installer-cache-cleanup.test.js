'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const installer = fs.readFileSync(path.join(root, 'build', 'installer.nsh'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'desktop', 'main.js'), 'utf8');

test('custom cache roots are identified by a MineTune marker before uninstall cleanup', () => {
  assert.match(mainSource, /\.minetune-cache-root/, 'the app must stamp its configured cache root');
  assert.match(mainSource, /'appId=' \+ APP_USER_MODEL_ID/, 'the root marker must carry the current app identity');
  assert.match(mainSource, /\.minetune-cache-dir/, 'the app must stamp only cache directories it creates');
  assert.match(installer, /Function un\.MineTuneRemoveCustomCache/);
  assert.match(installer, /\.minetune-cache-root/, 'the uninstaller must verify the MineTune marker before deleting cache directories');
  assert.match(installer, /\.minetune-cache-dir/, 'the uninstaller must require a per-directory ownership marker');
  assert.match(installer, /MINETUNE_MARKER_APP_ID/, 'the root marker appId must match the installed build');
  assert.match(installer, /Call un\.MineTuneRemoveCustomCache/, 'custom cache cleanup must run during uninstall');
  assert.match(installer, /cache-settings\.json/, 'the uninstaller must read the configured cache root');
  assert.doesNotMatch(installer, /\$APPDATA\\MineTune(?:\\|\b)/, 'cache/appdata cleanup must follow the install identity for internal beta');
  assert.ok(
    installer.indexOf('Call un.MineTuneRemoveCustomCache') < installer.indexOf('${If} $MineTuneDeleteAppData == "1"'),
    'cache cleanup must happen before the optional personal-data branch',
  );
});

test('custom cache cleanup requires a per-directory marker before every recursive delete', () => {
  const start = installer.indexOf('Function un.MineTuneRemoveCustomCache');
  const end = installer.indexOf('FunctionEnd', start);
  assert(start > 0 && end > start);
  const lines = installer.slice(start, end).split(/\r?\n/).map(line => line.trim());
  for (const dir of ['lyrics', 'chromium', 'beatmaps', 'native-helper-temp']) {
    const rm = lines.findIndex(line => line === `RMDir /r "$MineTuneCustomCacheRoot\\${dir}"`);
    assert.ok(rm > 0, `expected cleanup for ${dir}`);
    assert.equal(
      lines[rm - 1],
      `\${If} \${FileExists} "$MineTuneCustomCacheRoot\\${dir}\\.minetune-cache-dir"`,
      `${dir} must be guarded by its ownership marker`,
    );
  }
});

test('the uninstaller probe handles UTF-8 settings and non-ASCII cache roots via UTF-16LE', {
  skip: process.platform !== 'win32',
}, () => {
  const cleanupStart = installer.indexOf('Function un.MineTuneRemoveCustomCache');
  const line = installer.slice(cleanupStart).split(/\r?\n/).find(item => item.includes('nsExec::ExecToStack `powershell.exe'));
  assert.ok(line, 'custom cache cleanup command must exist');
  const start = line.indexOf('-Command "') + '-Command "'.length;
  const end = line.lastIndexOf('"`');
  assert(end > start);
  const command = line.slice(start, end)
    .replace(/\$\{MINETUNE_INSTALL_DIR_NAME\}/g, 'MineTune')
    .replace(/\$\{MINETUNE_MARKER_APP_ID\}/g, 'com.minetune.desktop')
    .replace(/\$\$/g, '$');
  assert.match(command, /-Encoding UTF8/, 'settings and marker files must be read as UTF-8');
  assert.match(command, /-Encoding Unicode/, 'the verified root must be written as UTF-16LE');

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-cache-probe-'));
  try {
    const appData = path.join(tempDir, 'appdata');
    const rootPath = path.join(tempDir, '自定义缓存根目录');
    const probeFile = path.join(tempDir, 'minetune-cache-root-probe.txt');
    fs.mkdirSync(path.join(appData, 'MineTune'), { recursive: true });
    fs.mkdirSync(rootPath, { recursive: true });
    fs.writeFileSync(
      path.join(appData, 'MineTune', 'cache-settings.json'),
      JSON.stringify({ rootPath }),
    );
    const markerFile = path.join(rootPath, '.minetune-cache-root');
    fs.writeFileSync(markerFile, 'appId=com.minetune.desktop\n');
    const probe = () => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      env: Object.assign({}, process.env, { APPDATA: appData, TEMP: tempDir, TMP: tempDir }),
      encoding: 'utf8',
    });
    const accepted = probe();
    assert.equal(accepted.status, 0);
    const verified = fs.readFileSync(probeFile).toString('utf16le').replace(/^\uFEFF/, '');
    assert.equal(verified, rootPath, 'non-ASCII custom cache roots must survive the probe');
    fs.unlinkSync(probeFile);
    fs.writeFileSync(markerFile, 'appId=com.minetune.beat.internal\n');
    const rejected = probe();
    assert.equal(rejected.status, 0);
    assert.equal(fs.existsSync(probeFile), false, 'another app marker must not produce a cleanup path');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
