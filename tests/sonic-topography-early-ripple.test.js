const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('sonic topography pointer ripple is safe before the preset initializes', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'sonic-topography-preset.js'), 'utf8');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'sonic-topography-preset.js' });

  const preset = sandbox.MineTuneSonicTopography;
  assert.ok(preset, 'preset should register on globalThis');
  assert.doesNotThrow(() => preset.pointerRipple(1, 2, 1.2));
});
