'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

function namedFunctionSource(text, name) {
  const declaration = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(text);
  if (!declaration) return '';
  const bodyStart = text.indexOf('{', declaration.index + declaration[0].length);
  if (bodyStart < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = bodyStart; index < text.length; index += 1) {
    const character = text[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'" || character === '`') {
      quote = character;
      continue;
    }
    if (character === '{') depth += 1;
    if (character === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(declaration.index, index + 1);
    }
  }
  return '';
}

test('login and main windows guard both top-level navigation and redirects', () => {
  const main = read('desktop/main.js');
  const functionSource = namedFunctionSource(main, 'installTopLevelNavigationGuard');
  assert.ok(functionSource, 'expected installTopLevelNavigationGuard()');
  const handlers = {};
  const opened = [];
  const context = {
    shell: { openExternal: (url) => { opened.push(url); return Promise.resolve(); } },
    isSafeExternalHttpsUrl: (url) => /^https:\/\//i.test(String(url)),
  };
  vm.runInNewContext(functionSource + '\nglobalThis.install = installTopLevelNavigationGuard;', context);
  const win = { isDestroyed: () => false, webContents: { on: (event, handler) => { handlers[event] = handler; } } };
  context.install(win, (url) => String(url).startsWith('https://music.163.com/'));
  assert.ok(handlers['will-navigate'] && handlers['will-redirect']);

  let prevented = 0;
  const event = { preventDefault: () => { prevented += 1; } };
  handlers['will-navigate'](event, 'https://music.163.com/#/login');
  assert.equal(prevented, 0);
  handlers['will-navigate'](event, 'https://evil.example/login');
  assert.equal(prevented, 1);
  assert.deepEqual(opened, ['https://evil.example/login']);
  handlers['will-redirect'](event, 'https://evil.example/frame', false, false);
  assert.equal(prevented, 1, 'subframe redirects must be left alone');
  handlers['will-redirect'](event, 'https://evil.example/main', false, true);
  assert.equal(prevented, 2);
  assert.deepEqual(opened, ['https://evil.example/login', 'https://evil.example/main']);

  assert.match(main, /installTopLevelNavigationGuard\(win, isTrustedMainDocumentUrl\)/);
  assert.match(main, /installTopLevelNavigationGuard\(loginWindow, isTrustedNeteaseLoginUrl\)/);
  assert.match(main, /installTopLevelNavigationGuard\(win, isTrustedQQLoginUrl\)/);
  assert.match(main, /installTopLevelNavigationGuard\(warmupWindow, isTrustedQQLoginUrl, \{ openExternal: false \}\)/);
  const qishuiAuth = read('qishui-auth-v6.js');
  assert.match(qishuiAuth, /isAllowedAssetNavigation/);
  assert.match(qishuiAuth, /webContents\.on\('will-navigate'/);
  assert.match(qishuiAuth, /webContents\.on\('will-redirect'/);
  assert.match(qishuiAuth, /setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/);
});

test('Qishui MFA script URLs are restricted to official HTTPS domains', () => {
  const html = read('qishui-auth-v6/security_host.html');
  const start = html.indexOf('const VERIFY_SCRIPT_DOMAIN_SUFFIXES');
  const end = html.indexOf('const trace =', start);
  assert.ok(start > 0 && end > start);
  const context = { URL };
  vm.runInNewContext(html.slice(start, end) + '\nglobalThis.check = isAllowedVerifyScriptUrl;', context);
  for (const url of [
    'https://api.qishui.com/passport/safe/verify.js',
    'https://lf3-static.bytednsdoc.com/verify.js',
    'https://lf-c-flwb.bytetos.com/verify.js',
    'https://lf1-cdn-tos.bytegoofy.com/verify.js',
  ]) assert.equal(context.check(url), true, 'should allow ' + url);
  for (const url of [
    'http://api.qishui.com/verify.js',
    'https://evil.example/verify.js',
    'https://api.qishui.com.evil.example/verify.js',
    'https://user:pass@api.qishui.com/verify.js',
    'file:///tmp/verify.js',
  ]) assert.equal(context.check(url), false, 'should reject ' + url);
  assert.match(html, /if \(!isAllowedVerifyScriptUrl\(resource\.toString\(\)\)\)/);
  assert.match(html, /if \(!isAllowedVerifyScriptUrl\(url\)\)/);
});

test('Qishui verification window keeps webSecurity enabled while allowing official API CORS', () => {
  const auth = read('qishui-auth-v6.js');
  assert.match(auth, /webSecurity: true/);
  assert.doesNotMatch(auth, /webSecurity:\s*false/);
  assert.match(auth, /Access-Control-Allow-Headers/);
  assert.match(auth, /Access-Control-Allow-Methods/);
  assert.match(auth, /Access-Control-Allow-Credentials/);
  const html = read('qishui-auth-v6/security_host.html');
  assert.doesNotMatch(html, /crossOrigin\s*=\s*['"]anonymous['"]/);
});

test('Qishui API helpers reject absolute and path-traversal apiPath values', () => {
  const api = read('qishui-api.js');
  const guardSource = namedFunctionSource(api, 'qishuiRequireRelativeApiPath');
  assert.ok(guardSource, 'expected qishuiRequireRelativeApiPath()');
  const context = {};
  vm.runInNewContext(guardSource + '\nglobalThis.check = qishuiRequireRelativeApiPath;', context);
  for (const value of ['/luna/pc/me', '/luna/pc/search/track', '/luna/feed/song-tab']) {
    assert.equal(context.check(value), value);
  }
  for (const value of [
    'https://evil.example/path',
    '//evil.example/path',
    '/luna/../admin',
    '/luna/%2e%2e/admin',
    '/luna/path?x=1',
    '/luna\\path',
    '',
  ]) {
    assert.throws(() => context.check(value), (error) => error && error.code === 'QISHUI_API_PATH_INVALID', value);
  }
  assert.match(namedFunctionSource(api, 'qishuiPcUrl'), /qishuiRequireRelativeApiPath\(apiPath\)/);
  const webRequest = namedFunctionSource(api, 'qishuiWebRequestJson');
  assert.match(webRequest, /qishuiRequireRelativeApiPath\(apiPath\)/);
  assert.doesNotMatch(webRequest, /\^https\?:/);
});

test('idle guide renders the shelf cue without ticking it and stops when idle', () => {
  const idle = read('public/js/modules/09-idle-toast-libraries.js');
  const mainLoop = read('public/js/modules/11-main-loop.js');
  const shelfManager = read('public/js/modules/04-shelf/01-manager-core.js');
  assert.doesNotMatch(idle, /tickShelfHoverCue\s*\(/);
  assert.match(idle, /var shelfCueValue = Number\(shelfHoverCue && shelfHoverCue\.value\) \|\| 0;/);
  assert.match(idle, /function wakeIdleGuideShelfCue\(\)/);
  assert.match(idle, /if \(IDLE_GUIDE_BACKGROUND_ENABLED\) scheduleIdleGuideFrame\(140\);/);
  assert.match(idle, /shouldShowShelfHoverCue\(shelfHoverCue\.value\)/);
  assert.match(shelfManager, /var cueVis = tickShelfHoverCue\(dt\);\s*if \(!group\) return;/);
  assert.match(mainLoop, /wakeIdleGuideShelfCue\(\)/);
});

test('default D-drive caches stay app-specific and the index bundle is cached', () => {
  const main = read('desktop/main.js');
  const installer = read('build/installer.nsh');
  const server = read('server.js');
  assert.match(main, /const cacheDirName = String\(APP_METADATA\.runtimeName \|\| APP_PACKAGE_INFO\.productName/);
  assert.match(main, /path\.join\(dDrive, cacheDirName\)/);
  assert.match(installer, /RMDir \/r "D:\\\$\{MINETUNE_INSTALL_DIR_NAME\}Cache"/);
  assert.match(server, /const INDEX_BUNDLE_IMMUTABLE/);
  assert.match(server, /let indexModuleBundleCache = null;/);
  assert.match(server, /if \(indexModuleBundleCache && indexModuleBundleCache\.key === cacheKey\)/);
});
