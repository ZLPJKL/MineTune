'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', '05-playback', '15-control-glass-animations.js'), 'utf8');
const start = source.indexOf('function supportsControlGlassSvgFilter()');
const end = source.indexOf('\nfunction ', start + 10);
assert.ok(start >= 0 && end > start);

function supports(ua) {
  const context = vm.createContext({
    navigator: { userAgent: ua },
    document: {
      createElement() {
        return { style: {} };
      },
    },
  });
  vm.runInContext(source.slice(start, end) + '\nthis.supports = supportsControlGlassSvgFilter;', context);
  return context.supports();
}

test('modern Chromium falls back from SVG backdrop glass to standard blur', () => {
  assert.equal(
    supports('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.159 Electron/45.8.3 Safari/537.36'),
    false,
    'Chromium 156 must not enable the slow SVG backdrop-filter path'
  );
  assert.equal(
    supports('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.7871.250 Safari/537.36'),
    false,
    'the regression starts at Chromium 150'
  );
  assert.equal(
    supports('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.7778.280 Safari/537.36'),
    true,
    'older Chromium keeps the SVG glass path'
  );
});

test('unsupported browsers keep the existing non-SVG fallback', () => {
  assert.equal(supports('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0'), false);
  assert.equal(supports('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'), false);
});
