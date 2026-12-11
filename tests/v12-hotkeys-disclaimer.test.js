const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const core = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '00-state', '00-core-stores.js'), 'utf8');
const hotkeys = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '07-fx', '06-hotkeys.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('all global hotkeys ship unset and the immersive action defaults to H', () => {
  const block = core.match(/var HOTKEY_ACTIONS = \[([\s\S]*?)\];/);
  assert.ok(block, 'HOTKEY_ACTIONS block should exist');
  const globals = [...block[1].matchAll(/global:\s*'([^']*)'/g)].map((m) => m[1]);
  assert.ok(globals.length >= 8, 'expected all hotkey actions');
  assert.deepEqual(globals.filter(Boolean), [], 'fresh installs must not register global hotkeys');
  assert.match(block[1], /key: 'toggleImmersiveMode'[^}]*local: 'KeyH'[^}]*global: ''/);
});

test('legacy global defaults are migrated without touching custom bindings', () => {
  assert.match(core, /HOTKEY_LEGACY_GLOBAL_DEFAULTS/);
  assert.match(hotkeys, /migrateLegacyGlobalHotkeyDefaults/);
  assert.match(hotkeys, /settings\.global\[actionKey\] = ''/);
  assert.match(hotkeys, /HOTKEY_GLOBAL_DEFAULTS_CLEARED_KEY/);
});

test('immersive hotkey is wired and the disclaimer can be reopened from the titlebar', () => {
  assert.match(hotkeys, /actionKey === 'toggleImmersiveMode'\) return toggleImmersiveMode\(\)/);
  assert.match(index, /id="disclaimer-btn"/);
  assert.match(index, /id="disclaimer-btn"[\s\S]*?onclick="openStartupDisclaimer\(\)"/);
  assert.ok(index.indexOf('id="disclaimer-btn"') < index.indexOf('id="visual-guide-btn"'), 'disclaimer button sits left of help');
});

test('disclaimer states the software is free and the entry matches the titlebar buttons', () => {
  const css = fs.readFileSync(path.join(root, 'public', 'css', 'index.css'), 'utf8');
  assert.match(index, /免费使用：[\s\S]*?不收取任何费用/);
  assert.match(css, /body\.desktop-shell #desktop-titlebar #visual-guide-btn,\s*body\.desktop-shell #desktop-titlebar #disclaimer-btn,/);
  assert.match(css, /#disclaimer-btn,\s*body\.desktop-shell #desktop-titlebar #disclaimer-btn,[\s\S]*?background: rgba\(36, 38, 44, \.46\) !important;/);
});
