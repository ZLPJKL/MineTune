'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const persistence = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '02-visual', '04-visual-settings-persistence.js'), 'utf8');
const coreStores = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '00-state', '00-core-stores.js'), 'utf8');
const fxDefaults = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '00-state', '04-fx-defaults.js'), 'utf8');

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

const MARKER = 'locked-by-default-v1';

function buildMigration() {
  const source = namedFunctionSource(persistence, 'migrateStoredDesktopLyricsLock');
  assert.ok(source, 'expected migrateStoredDesktopLyricsLock()');
  return vm.runInNewContext(`(${source})`, {
    plainCurrentFxAutosavePayload(value) {
      return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    },
    fxDefaults: { desktopLyricsClickThrough: true },
    DESKTOP_LYRICS_LOCK_MIGRATION: MARKER,
    Object,
  });
}

test('1.3.3 ships a locked-by-default desktop lyrics window', () => {
  assert.match(fxDefaults, /desktopLyricsClickThrough:\s*true/, 'the shipped default must stay locked');
  assert.match(coreStores, /var DESKTOP_LYRICS_LOCK_MIGRATION = 'locked-by-default-v1';/);
});

test('a 1.3.2 archive is migrated to the locked default and nothing else', () => {
  const migrate = buildMigration();
  const legacy = {
    desktopLyricsSchema: 'desktop-lyrics-v3',
    desktopLyricsClickThrough: false,
    desktopLyricsY: 0.24,
    desktopLyricsCinema: true,
    desktopLyricsFps: 60,
  };
  const migrated = migrate(legacy);
  assert.equal(migrated.desktopLyricsClickThrough, true, 'legacy archives must open locked');
  assert.equal(migrated.desktopLyricsLockMigration, MARKER, 'the migration must be recorded');
  assert.equal(migrated.desktopLyricsY, 0.24, 'the saved position must survive');
  assert.equal(migrated.desktopLyricsCinema, true, 'cinema must survive');
  assert.equal(migrated.desktopLyricsFps, 60, 'fps must survive');
});

test('an already migrated or unrelated archive is left untouched', () => {
  const migrate = buildMigration();
  const migrated = { desktopLyricsSchema: 'desktop-lyrics-v3', desktopLyricsClickThrough: false, desktopLyricsLockMigration: MARKER };
  assert.equal(migrate(migrated).desktopLyricsClickThrough, false, 'a user who unlocked again keeps that choice');

  const starter = { desktopLyricsSchema: 'desktop-lyrics-v1', desktopLyricsClickThrough: false };
  assert.equal(migrate(starter).desktopLyricsClickThrough, false, 'other schema versions are not ours to rewrite');

  assert.equal(migrate(null), null);
  assert.equal(migrate([]), null);
});

test('the migration runs at the single read choke point', () => {
  const read = namedFunctionSource(persistence, 'readCurrentFxAutosaveStorageRaw');
  assert.ok(read, 'expected readCurrentFxAutosaveStorageRaw()');
  assert.match(read, /migrateStoredDesktopLyricsLock\(chooseCurrentFxAutosaveRaw\(localRaw, diskRaw\)\)/,
    'every consumer, including scoped saves built on the stored base, must see the migrated lock flag');
  assert.match(read, /return resolved;/, 'the migrated payload must be returned through the in-memory cache choke point');
});

test('the lock migration does not reset unrelated lyrics options', () => {
  // Resetting through a new desktop-lyrics schema version would also drop
  // cinema / highlight / fps, which is why the separate marker exists.
  assert.match(persistence, /desktopLyricsSchema === 'desktop-lyrics-v3'/);
  assert.match(persistence, /desktopLyricsCinema: desktopLyricsSchemaReady \? raw\.desktopLyricsCinema !== false/);
});

test('every autosave writer stamps the migration marker', () => {
  const patchWriter = namedFunctionSource(persistence, 'saveCurrentFxAutosavePatch');
  assert.ok(patchWriter, 'expected saveCurrentFxAutosavePatch()');
  assert.match(patchWriter, /desktopLyricsLockMigration = DESKTOP_LYRICS_LOCK_MIGRATION/);

  const layoutWriter = namedFunctionSource(persistence, 'saveLyricLayout');
  assert.ok(layoutWriter, 'expected saveLyricLayout()');
  assert.match(layoutWriter, /desktopLyricsLockMigration: DESKTOP_LYRICS_LOCK_MIGRATION/);

  const scopedWriter = namedFunctionSource(persistence, 'scopeCurrentFxAutosavePayload');
  assert.ok(scopedWriter, 'expected scopeCurrentFxAutosavePayload()');
  assert.match(scopedWriter, /desktopLyricsLockMigration: payload\.desktopLyricsLockMigration \|\| base\.desktopLyricsLockMigration \|\| DESKTOP_LYRICS_LOCK_MIGRATION/);
});
