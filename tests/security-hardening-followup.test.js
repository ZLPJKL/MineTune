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
  assert.match(main, /function isTrustedKugouLoginUrl/);
  assert.match(main, /installTopLevelNavigationGuard\(loginWindow, isTrustedKugouLoginUrl\)/);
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
