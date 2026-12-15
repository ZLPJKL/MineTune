'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appRoot = path.resolve(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(appRoot, relativePath), 'utf8');
}

const serverText = read('server.js');
const updateUiText = read('public/js/modules/08-account/00-update-preview.js');
const updateStateText = read('public/js/modules/00-state/01-perf-render-state.js');
const htmlText = read('public/index.html');
const packageData = JSON.parse(read('package.json'));

function serverFunctionSource(name, nextName) {
  const start = serverText.indexOf(`function ${name}(`);
  const end = serverText.indexOf(`function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `missing ${name}`);
  assert.notEqual(end, -1, `missing ${nextName}`);
  return serverText.slice(start, end);
}

test('release update metadata accepts only a bounded HTTPS external page', () => {
  assert.equal(packageData.version, '1.3.15');
  assert.equal(packageData.minetune.update.preview, false);
  assert.match(serverText, /function safeExternalUpdateUrl\(value\)/);
  assert.match(serverText, /raw\.length > 2048/);
  assert.match(serverText, /parsed\.protocol !== 'https:'/);
  assert.match(serverText, /minetune-download-page/);
  assert.match(serverText, /function extractReleaseDownloadPages\(body\)/);
  assert.match(serverText, /const downloadPages = extractReleaseDownloadPages\(data\.body\)/);
  assert.match(serverText, /const downloadPageUrl = externalUrl \|\| htmlUrl/);
  assert.match(serverText, /\n\s+downloadPageUrl,/);
  assert.match(serverText, /\n\s+downloadPages,/);
  assert.match(serverText, /patchAvailable:\s*false/);
  assert.match(htmlText, /id="update-modal-version"[^>]*>\s*<\/div>/);
  assert.doesNotMatch(htmlText, /id="update-modal-version"[^>]*>v\d/);
  assert.ok(updateStateText.includes("currentVersion: '" + packageData.version + "'"));
  assert.match(updateStateText, new RegExp("^  version: '" + packageData.version.replace(/\./g, '\\.') + "',?$", 'm'));
  assert.match(serverText, /APP_VERSION = process\.env\.MINETUNE_VERSION \|\| APP_PACKAGE\.version \|\| '0\.0\.0'/);
  assert.doesNotMatch(htmlText, /最新网盘链接/);
  assert.doesNotMatch(updateStateText, /最新网盘链接/);
  assert.doesNotMatch(serverText, /本次下载入口已更换/);
  assert.match(htmlText, /id="update-download-sources"/);
});

test('removed local update routes stay disabled and their workers stay absent', () => {
  assert.match(serverText, /pn === '\/api\/update\/download'/);
  assert.match(serverText, /pn === '\/api\/update\/patch'/);
  assert.match(serverText, /error:\s*'UPDATE_EXTERNAL_ONLY'/);
  assert.match(serverText, /\},\s*410\);/);
  assert.doesNotMatch(serverText, /startUpdateDownloadJob/);
  assert.doesNotMatch(serverText, /startUpdatePatchJob/);
  assert.doesNotMatch(serverText, /updateDownloadJobs/);
  assert.doesNotMatch(serverText, /PATCH_ALLOWED/);
  assert.doesNotMatch(serverText, /UPDATE_DOWNLOAD_DIR/);
  assert.doesNotMatch(serverText, /pickPatchAsset/);
});

test('release body preserves all three labelled HTTPS download pages', () => {
  const sandbox = { URL, Set };
  vm.runInNewContext([
    serverFunctionSource('cleanReleaseLine', 'extractReleaseNotes'),
    serverFunctionSource('safeExternalUpdateUrl', 'normalizeUpdateDownloadPages'),
    serverFunctionSource('normalizeUpdateDownloadPages', 'extractReleaseDownloadPages'),
    serverFunctionSource('extractReleaseDownloadPages', 'extractReleaseDownloadPage'),
  ].join('\n'), sandbox);
  const pages = sandbox.extractReleaseDownloadPages([
    '<!-- minetune-download-page: 夸克盘|https://pan.quark.cn/s/df00d9520835 -->',
    '<!-- minetune-download-page: 百度云|https://pan.baidu.com/s/1UAAyvXHNJjxVXAHIPtl4Ow?pwd=SJHP -->',
    '<!-- minetune-download-page: 蓝奏云|https://xxhuber.lanzout.com/s/MineTune -->',
    '<!-- minetune-download-page: 不安全|http://example.com/file -->',
  ].join('\n'));
  assert.deepEqual(JSON.parse(JSON.stringify(pages)), [
    { label: '夸克盘', url: 'https://pan.quark.cn/s/df00d9520835' },
    { label: '百度云', url: 'https://pan.baidu.com/s/1UAAyvXHNJjxVXAHIPtl4Ow?pwd=SJHP' },
    { label: '蓝奏云', url: 'https://xxhuber.lanzout.com/s/MineTune' },
  ]);
});

test('renderer opens the external page without local installer or patch calls', () => {
  assert.match(updateUiText, /desktopWindow\.openUpdatePage\(target\)/);
  assert.match(updateUiText, /new URL\(raw\)\.protocol === 'https:'/);
  assert.match(updateUiText, /function openUpdateDownloadSource\(index\)/);
  assert.match(updateUiText, /Array\.isArray\(release\.downloadPages\)/);
  assert.match(updateUiText, /Array\.isArray\(data\.downloadPages\)/);
  assert.match(updateUiText, /explicitPages === null/);
  assert.match(updateUiText, /update-download-source/);
  assert.match(updateUiText, /软件不会在本地下载或应用补丁/);
  assert.doesNotMatch(updateUiText, /\/api\/update\/download/);
  assert.doesNotMatch(updateUiText, /\/api\/update\/patch/);
  assert.doesNotMatch(updateUiText, /openUpdateInstaller/);
  assert.doesNotMatch(updateUiText, /快速补丁/);
});
