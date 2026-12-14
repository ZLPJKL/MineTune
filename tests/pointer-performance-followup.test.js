'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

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

test('UI hit-testing trusts pointer event targets and caches synthetic coordinate probes', () => {
  const source = read('public/js/modules/02-visual/00-pointer-cover-particles.js');
  let now = 0;
  let elementPointCalls = 0;
  const context = {
    UI_HIT_SELECTOR: '#ui,.modal',
    pointerUiHitCache: { x: NaN, y: NaN, at: 0, hit: false },
    window: {},
    performance: { now: () => now },
    document: {
      documentElement: {},
      elementFromPoint: () => {
        elementPointCalls += 1;
        return { closest: (selector) => selector === '#ui,.modal' ? {} : null };
      },
    },
  };
  vm.runInNewContext(
    namedFunctionSource(source, 'isPointerOverUi') + '\nglobalThis.isOverUi = isPointerOverUi;',
    context,
  );
  const targetEvent = { clientX: 10, clientY: 10, target: { closest: (selector) => selector === '#ui,.modal' ? {} : null } };
  assert.equal(context.isOverUi(targetEvent), true);
  assert.equal(elementPointCalls, 0, 'a real pointer target must not force elementFromPoint');
  const synthetic = { clientX: 30, clientY: 40 };
  assert.equal(context.isOverUi(synthetic), true);
  assert.equal(elementPointCalls, 1);
  now = 30;
  assert.equal(context.isOverUi(synthetic), true);
  assert.equal(elementPointCalls, 1, 'repeated held-pointer ticks reuse the short-lived probe');
  now = 200;
  assert.equal(context.isOverUi(synthetic), true);
  assert.equal(elementPointCalls, 2);
});

test('pointer hover handlers avoid layout reads for closed panels and cache control rects', () => {
  const controls = read('public/js/modules/01-scene/04-bottom-controls-cursor.js');
  const peek = read('public/js/modules/10-shell/02-peek-panels-upload.js');
  assert.match(controls, /var controlsPointerRectsCache = \{ at: 0, key: '', rects: null \}/);
  assert.match(controls, /function controlsPointerRects\(bar, fxPanel, fxFab, fxPanelActive, mini\)/);
  assert.match(controls, /if \(fxPanelActive && fxPanel\) rects\.fxPanel = fxPanel\.getBoundingClientRect\(\)/);
  assert.match(controls, /if \(miniQueueOpen && mini\) rects\.mini = mini\.getBoundingClientRect\(\)/);
  assert.match(peek, /var saRect = saOn \? sa\.getBoundingClientRect\(\) : null;/);
  assert.match(peek, /var fpRect = fpOn \? fp\.getBoundingClientRect\(\) : null;/);
  assert.match(peek, /var ppRect = ppOn \? pp\.getBoundingClientRect\(\) : null;/);
  assert.match(peek, /var ppRectImm = ppOnImm \? pp\.getBoundingClientRect\(\) : null;/);
});
