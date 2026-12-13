'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public', 'css', 'index.css'), 'utf8');
const bindings = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '07-fx', '07-bindings-shelf-immersive.js'), 'utf8');
const hotkeys = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '07-fx', '06-hotkeys.js'), 'utf8');
const shell = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '10-shell', '04-desktop-overlay-fullscreen.js'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'desktop', 'main.js'), 'utf8');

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

test('the desktop control panel carries an explicit exit action', () => {
  assert.match(html, /id="desktop-mode-exit-button"/, 'the panel needs a visible exit entry');
  assert.match(html, /退出桌面模式/, 'the exit row must say what it does');
  assert.match(html, /desktop-mode-exit-glyph/, 'the exit row uses its own glyph slot instead of a switch track');
  assert.doesNotMatch(html, /id="desktop-mode-exit-button"[^>]*role="switch"/, 'exit is an action, not a toggle state');
});

test('the exit row follows the existing glass and accent styling', () => {
  assert.match(css, /\.desktop-mode-exit \{/);
  assert.match(css, /\.desktop-mode-exit:hover,[\s\S]{0,160}rgba\(var\(--fc-accent-rgb\), \.42\)/);
  assert.match(css, /\.desktop-mode-exit-glyph svg \{/);
});

test('exiting reuses the single apply path and reports the result', () => {
  const setter = namedFunctionSource(bindings, 'setWallpaperModeFromUi');
  assert.ok(setter, 'expected setWallpaperModeFromUi()');
  assert.match(setter, /fx\.wallpaperMode = desired;/);
  assert.match(setter, /applyWallpaperModeState\(true\)/);
  assert.match(setter, /'已退出完整桌面模式'/, 'the exit toast must match the hotkey and panel wording');

  const toggle = namedFunctionSource(bindings, 'toggleWallpaperModeFromUi');
  assert.match(toggle, /setWallpaperModeFromUi\(!fx\.wallpaperMode\)/, 'toggle must delegate instead of duplicating the apply logic');

  const exit = namedFunctionSource(bindings, 'exitWallpaperModeFromUi');
  assert.match(exit, /setWallpaperModeFromUi\(false\)/, 'exit must be an explicit disable, not a flip');
});

test('the control panel button closes itself before leaving the mode', () => {
  const init = namedFunctionSource(shell, 'initDesktopModeControls');
  assert.ok(init, 'expected initDesktopModeControls()');
  assert.match(init, /var exitButton = document\.getElementById\('desktop-mode-exit-button'\)/);
  assert.match(init, /exitButton\.addEventListener\('click'[\s\S]{0,200}setDesktopModeControlsOpen\(false\)[\s\S]{0,160}exitWallpaperModeFromUi\(\)/);
});

test('the desktop interaction hotkey shares the same exit path', () => {
  const execute = namedFunctionSource(hotkeys, 'executeHotkeyAction');
  assert.ok(execute, 'expected executeHotkeyAction()');
  assert.match(execute, /setWallpaperModeFromUi\(!\(state && state\.isDesktopEmbedded\)\)/,
    'the hotkey must not keep its own fx.wallpaperMode writes');
  assert.doesNotMatch(execute, /fx\.wallpaperMode = (?:true|false)/);
});

test('Escape keeps its main-process exit path', () => {
  // The renderer never sees Escape while the desktop layer is embedded; the
  // main process owns both the global shortcut and the focused-window path.
  // The desktop control and the fx panel both promise "Esc 退出", so neither
  // path may disappear without the copy changing.
  const register = namedFunctionSource(mainSource, 'registerFullDesktopEscapeShortcut');
  assert.ok(register, 'expected registerFullDesktopEscapeShortcut()');
  assert.match(register, /globalShortcut\.register\('Escape', \(\) => requestFullDesktopEscapeExit\('escape-key'\)\)/);

  const request = namedFunctionSource(mainSource, 'requestFullDesktopEscapeExit');
  assert.ok(request, 'expected requestFullDesktopEscapeExit()');
  assert.match(request, /disableFullDesktopMode\(reason\)/, 'the request must actually leave the mode');

  assert.match(mainSource, /input\.key === 'Escape'[\s\S]{0,160}requestFullDesktopEscapeExit\('escape-key'\)/,
    'the focused-window key path must stay wired');
  assert.match(mainSource, /escapeShortcutRegistered: fullDesktopEscapeRegistered === true/,
    'the runtime status must keep reporting the Escape registration');
});
