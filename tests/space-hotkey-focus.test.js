'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const coverSource = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '05-playback', '01-cover-custom-map.js'), 'utf8');
const shortcutsSource = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '10-shell', '01-viewport-resize-shortcuts.js'), 'utf8');
const shelfSource = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '04-shelf', '06-keyboard-camera-events.js'), 'utf8');
const hotkeysSource = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '07-fx', '06-hotkeys.js'), 'utf8');
const splashSource = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '10-shell', '03-splash.js'), 'utf8');

function createSpaceFocusHarness() {
  const listeners = { focusin: [], pointerdown: [] };
  const document = {
    activeElement: null,
    addEventListener(type, listener) {
      if (listeners[type]) listeners[type].push(listener);
    },
  };
  const context = vm.createContext({ document, WeakSet, console });
  vm.runInContext(
    coverSource + '\nthis.isTextEntryTarget = isTextEntryTarget; this.shouldYieldSpaceToFocusedControl = shouldYieldSpaceToFocusedControl;',
    context,
  );
  return {
    document,
    isTextEntryTarget: context.isTextEntryTarget,
    shouldYield: context.shouldYieldSpaceToFocusedControl,
    dispatch(type, target) {
      for (const listener of listeners[type]) listener({ target });
    },
  };
}

function createTarget(tagName, attributes = {}) {
  const state = { focusVisible: false };
  const target = {
    tagName,
    isContentEditable: attributes.isContentEditable === true,
    getAttribute(name) {
      return attributes[name] || '';
    },
    closest() {
      return null;
    },
    matches(selector) {
      return selector === ':focus-visible' && state.focusVisible;
    },
  };
  return { target, state };
}

test('Space yields to text editing but not to a mouse-clicked button or form control', () => {
  const harness = createSpaceFocusHarness();
  const text = createTarget('INPUT', { type: 'text' });
  const checkbox = createTarget('INPUT', { type: 'checkbox' });
  const range = createTarget('INPUT', { type: 'range' });
  const textarea = createTarget('TEXTAREA');
  assert.equal(harness.isTextEntryTarget(text.target), true);
  assert.equal(harness.isTextEntryTarget(textarea.target), true);
  assert.equal(harness.isTextEntryTarget(checkbox.target), false);
  assert.equal(harness.isTextEntryTarget(range.target), false);

  const button = createTarget('BUTTON');
  harness.document.activeElement = button.target;
  harness.dispatch('focusin', button.target);
  assert.equal(harness.shouldYield(button.target), false);
  // Chromium may flip the live :focus-visible match during the following
  // keydown. The decision must use the state cached at focusin time.
  button.state.focusVisible = true;
  assert.equal(harness.shouldYield(button.target), false);

  const keyboardButton = createTarget('BUTTON');
  keyboardButton.state.focusVisible = true;
  harness.dispatch('focusin', keyboardButton.target);
  assert.equal(harness.shouldYield(keyboardButton.target), true);
  harness.document.activeElement = keyboardButton.target;
  harness.dispatch('pointerdown', keyboardButton.target);
  assert.equal(harness.shouldYield(keyboardButton.target), false);

  harness.dispatch('focusin', text.target);
  assert.equal(harness.shouldYield(text.target), true, 'text edits keep their own Space key');
});

test('Space routing only yields to keyboard-focused controls and bypasses inline target keydown handlers', () => {
  assert.match(shortcutsSource, /document\.addEventListener\('keydown', function \(e\) \{\s*if \(e\.code === 'Space'\) handleSpaceKeyboardShortcut\(e\);\s*\}, true\);/);
  assert.match(shortcutsSource, /document\.addEventListener\('keydown', function \(e\) \{\s*if \(e\.code === 'Space'\) return;/);
  assert.match(shortcutsSource, /function handleSpaceKeyboardShortcut\(e\) \{\s*if \(e\.defaultPrevented\) return false;/);
  assert.match(shortcutsSource, /if \(shouldYieldSpaceToFocusedControl\(e\.target\)\) return false;/);
  assert.doesNotMatch(shortcutsSource, /isInteractiveActivationTarget\(e\.target\)/);
  assert.match(shelfSource, /!shouldYieldSpaceToFocusedControl\(e\.target\)/);
  assert.doesNotMatch(shelfSource, /isInteractiveActivationTarget\(e\.target\)/);
  assert.match(hotkeysSource, /isTypingTarget\(e\.target\) && !\(e\.code === 'Space' && !shouldYieldSpaceToFocusedControl\(e\.target\)\)/);
  assert.match(splashSource, /\}, true\);\n  if \(reduceSplashMotion\) \{/);
});
