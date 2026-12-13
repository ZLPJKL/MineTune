'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const mainSource = fs.readFileSync(path.join(root, 'desktop', 'main.js'), 'utf8');
const startupBindings = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '10-shell', '05-startup-bindings.js'), 'utf8');
const quickCheck = fs.readFileSync(path.join(root, 'scripts', 'quick-check.js'), 'utf8');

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

test('a hidden overlay is repaired instead of leaving the toggle on with nothing on screen', () => {
  const ensureVisible = namedFunctionSource(mainSource, 'ensureDesktopLyricsWindowVisible');
  assert.ok(ensureVisible, 'expected ensureDesktopLyricsWindowVisible()');
  assert.match(ensureVisible, /win\.showInactive\(\)/);
  assert.match(ensureVisible, /desktopLyricsState\.enabled !== true/, 'only an enabled overlay may be re-shown');

  // createDesktopLyricsWindow() has an object default parameter, so assert on
  // the source instead of trying to cut out its body with a brace scanner.
  assert.match(mainSource, /ensureDesktopLyricsWindowVisible\('state-push'\)/, 'every state push must repair a hidden window');
  assert.match(mainSource, /ensureDesktopLyricsWindowVisible\('did-finish-load'\)/);
  assert.match(mainSource, /ensureDesktopLyricsWindowVisible\('startup-watchdog'\)/);
  assert.match(startupBindings, /setTimeout\(function \(\) \{[\s\S]{0,240}applyDesktopLyricsState\(false\);[\s\S]{0,40}\}, 1600\);/,
    'the shell must re-assert the overlay once after startup');
});

test('only a real drag persists the spot, never programmatic placement', () => {
  const moveByStart = mainSource.indexOf("'minetune-desktop-lyrics-move-by'");
  assert.ok(moveByStart > 0, 'expected the move-by IPC handler');
  const moveBy = mainSource.slice(moveByStart, moveByStart + 1400);
  assert.match(moveBy, /saveDesktopLyricsBounds\(desktopLyricsUserBounds\)/,
    'the production drag path must persist the moved bounds');
  assert.match(moveBy, /constrainDesktopLyricsBounds\(next, \{ verticalSlack: true \}\)/,
    'a drag must stay reachable instead of being able to vanish off-screen');
  assert.match(mainSource, /desktopLyricsWindow\.on\('moved', rememberDesktopLyricsBounds\);/);
  assert.doesNotMatch(mainSource, /desktopLyricsWindow\.on\('move', rememberDesktopLyricsBounds\);/,
    'the streaming move event also fires for startup placement, so it must not write a preference');
  const remember = namedFunctionSource(mainSource, 'rememberDesktopLyricsBounds');
  assert.match(remember, /saveDesktopLyricsBounds\(desktopLyricsUserBounds\)/, 'a drag must persist the spot');
});

test('the remembered spot is stored and restored across restarts', () => {
  assert.match(mainSource, /const DESKTOP_LYRICS_BOUNDS_FILE = 'desktop-lyrics-bounds\.json';/);

  const load = namedFunctionSource(mainSource, 'loadDesktopLyricsUserBounds');
  assert.ok(load, 'expected loadDesktopLyricsUserBounds()');
  assert.match(load, /readSavedDesktopLyricsBounds\(\)/);

  assert.match(mainSource, /loadDesktopLyricsUserBounds\(\)/);
  assert.match(mainSource, /clearSavedDesktopLyricsBounds\(\)/, 'moving the height slider must release the remembered spot');
  assert.match(mainSource, /force: yChanged \|\| !desktopLyricsUserBounds/);
});

test('saved bounds survive a validation pass that rejects unusable values', () => {
  const readSource = namedFunctionSource(mainSource, 'readSavedDesktopLyricsBounds');
  assert.ok(readSource, 'expected readSavedDesktopLyricsBounds()');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-lyrics-bounds-'));
  const file = path.join(tempDir, 'desktop-lyrics-bounds.json');
  const displays = [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }];
  const build = () => vm.runInNewContext(`(${readSource})`, {
    fs,
    path,
    JSON,
    Number,
    Math,
    console,
    desktopLyricsBoundsPath: () => file,
    screen: { getAllDisplays: () => displays },
  });

  fs.writeFileSync(file, JSON.stringify({ x: 100, y: 80, width: 1200, height: 400 }));
  assert.deepEqual({ ...build()() }, { x: 100, y: 80, width: 1200, height: 400 });

  fs.writeFileSync(file, JSON.stringify({ x: 4000, y: 3000, width: 1200, height: 400 }));
  assert.equal(build()(), null, 'a spot on a disconnected display must fall back to the default');

  fs.writeFileSync(file, JSON.stringify({ x: 10, y: 10, width: 40, height: 20 }));
  assert.equal(build()(), null, 'absurdly small bounds are not a usable spot');

  fs.writeFileSync(file, 'not json');
  assert.equal(build()(), null, 'a corrupt file must not break startup');

  fs.unlinkSync(file);
  assert.equal(build()(), null);

  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) { }
});

test('the height slider can reach the real screen edges', () => {
  // The function has an object default parameter, so assert on the source.
  assert.match(mainSource, /function constrainDesktopLyricsBounds\(bounds, options = \{\}\)/);
  assert.match(mainSource, /options\.verticalSlack === true/, 'the clamp needs an explicit slack mode');
  assert.match(mainSource, /area\.y - verticalSlack/, 'the window must be allowed above the top edge');
  assert.match(mainSource, /maxY \+ verticalSlack/, 'and below the bottom edge');
  assert.match(mainSource, /setDesktopLyricsBounds\([\s\S]{0,240}verticalSlack: true/,
    'desktop lyrics placement must use the slack so the text can sit at the very top');
});

test('the full check keeps guarding the startup repair and the remembered spot', () => {
  assert.match(quickCheck, /desktop-lyrics-bounds/);
  assert.match(quickCheck, /ensureDesktopLyricsWindowVisible/);
  assert.match(quickCheck, /rememberDesktopLyricsBounds/);
});
