'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.resolve(__dirname, '..', 'public', 'desktop-lyrics.html'), 'utf8');
const mainSource = fs.readFileSync(path.resolve(__dirname, '..', 'desktop', 'main.js'), 'utf8');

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

test('a locked lyrics window never installs a clipping shape', () => {
  const shape = namedFunctionSource(html, 'sendLyricsShape');
  assert.ok(shape, 'expected sendLyricsShape()');
  assert.match(shape, /if \(isLocked\(\)\) \{/, 'locked mode must short-circuit before building rects');
  assert.match(shape, /setLyricsShape\(\[\]\)/, 'locked mode must clear the shape so nothing is clipped');
  assert.match(shape, /lyricsShapeCleared/, 'the clear must be sent once, not on every state push');
});

test('the hint only re-sends its hit region when visibility actually changes', () => {
  const hint = namedFunctionSource(html, 'setHintVisible');
  assert.ok(hint, 'expected setHintVisible()');
  assert.match(hint, /if \(next === hintVisible\) return;/, 'pointer moves must not fire set-shape on every event');
  assert.match(hint, /hintSettleTimer = setTimeout/, 'the pill settles after its transition, so the rect needs a refresh');
});

test('the hidden hint pill keeps no click-eating region for its close button', () => {
  const shape = namedFunctionSource(html, 'sendLyricsShape');
  assert.doesNotMatch(shape, /!isLocked\(\) && closeLyricsBtn/, 'the close button rect must not be added while the pill is invisible');
  assert.match(shape, /if \(hintVisible\) \{[\s\S]*closeLyricsBtn/, 'close-button hit region belongs to the visible hint state');
});

test('an empty shape request cannot make an interactive window swallow clicks', () => {
  const handlerStart = mainSource.indexOf("'minetune-desktop-lyrics-set-shape'");
  assert.ok(handlerStart > 0, 'expected the set-shape IPC handler');
  const handlerEnd = mainSource.indexOf("'minetune-desktop-lyrics-set-lock-state'", handlerStart);
  assert.ok(handlerEnd > handlerStart, 'expected the next desktop-lyrics IPC handler');
  const handler = mainSource.slice(handlerStart, handlerEnd);
  assert.match(handler, /const locked = desktopLyricsState\.clickThrough === true;/);
  const clears = handler.match(/if \(locked\) desktopLyricsWindow\.setShape\(\[\]\);/g) || [];
  assert.equal(clears.length, 2, 'both the empty-request and all-filtered paths may only reset a locked window');
  assert.doesNotMatch(handler, /desktopLyricsWindow\.setShape\(clean\);\s*\}\s*return \{ ok: true, count: 0 \}/);
});

test('a stale closed event cannot orphan a freshly created lyrics window', () => {
  assert.match(mainSource, /const lyricsWindow = desktopLyricsWindow;/);
  assert.match(mainSource, /if \(desktopLyricsWindow !== lyricsWindow\) return;/, 'the closed handler must ignore events for a replaced window');
});
