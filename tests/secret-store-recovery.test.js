'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

function createFakeSafeStorage() {
  const state = { available: true, failDecrypt: false };
  return {
    state,
    isEncryptionAvailable() {
      return state.available;
    },
    encryptString(value) {
      if (!state.available) throw new Error('DPAPI unavailable');
      return Buffer.from('FAKE-DPAPI:' + Buffer.from(String(value), 'utf8').toString('base64'), 'utf8');
    },
    decryptString(buffer) {
      if (!state.available || state.failDecrypt) throw new Error('DPAPI decrypt failed');
      const text = Buffer.from(buffer).toString('utf8');
      if (!text.startsWith('FAKE-DPAPI:')) throw new Error('invalid wrapped credential key');
      return Buffer.from(text.slice('FAKE-DPAPI:'.length), 'base64').toString('utf8');
    },
  };
}

function loadStoreWithFakeSafeStorage(fakeSafeStorage) {
  const resolved = require.resolve('../security/secret-store');
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return { safeStorage: fakeSafeStorage };
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[resolved];
    return require(resolved);
  } finally {
    Module._load = originalLoad;
  }
}

function setupTempKeyEnvironment(t) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-secret-recovery-'));
  const previousKeyFile = process.env.MINETUNE_SECRET_KEY_FILE;
  const keyFile = path.join(tempDir, 'secret.key');
  process.env.MINETUNE_SECRET_KEY_FILE = keyFile;
  t.after(() => {
    if (previousKeyFile === undefined) delete process.env.MINETUNE_SECRET_KEY_FILE;
    else process.env.MINETUNE_SECRET_KEY_FILE = previousKeyFile;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
  return { tempDir, keyFile };
}

function countPrefixed(dir, prefix) {
  return fs.readdirSync(dir).filter((name) => name.startsWith(prefix)).length;
}

test('an unreadable credential key is preserved and rotated so new logins survive restarts', (t) => {
  const { tempDir, keyFile } = setupTempKeyEnvironment(t);
  const fake = createFakeSafeStorage();
  const cookieFile = path.join(tempDir, '.cookie');

  const first = loadStoreWithFakeSafeStorage(fake);
  assert.equal(first.writeSecretFile(cookieFile, 'MUSIC_U=old-session'), true);
  const oldCiphertext = fs.readFileSync(cookieFile, 'utf8');
  assert.ok(oldCiphertext.startsWith(first.PREFIX));

  // Simulate a key file that exists but can no longer be unwrapped (for
  // example after the earlier key-overwrite bug or a moved DPAPI profile).
  fs.writeFileSync(keyFile, JSON.stringify({
    version: 1,
    key: Buffer.from('wrapped-by-a-lost-dpapi-context').toString('base64'),
  }), 'utf8');

  const second = loadStoreWithFakeSafeStorage(fake);
  const freshCipher = second.encryptText('probe');
  assert.equal(typeof freshCipher, 'string');
  assert.ok(freshCipher.startsWith(second.PREFIX), 'rotation must restore credential encryption');
  assert.equal(countPrefixed(tempDir, 'secret.key.unreadable-'), 1, 'the unreadable key gets one backup');
  assert.equal(fs.readFileSync(cookieFile, 'utf8'), oldCiphertext, 'reading must not erase an old ciphertext');

  assert.equal(second.readSecretFile(cookieFile), '', 'a ciphertext from the lost key still reads as signed out');
  assert.equal(countPrefixed(tempDir, '.cookie.unreadable-'), 1, 'the old ciphertext is preserved before replacement');
  assert.equal(second.readSecretFile(cookieFile), '');
  assert.equal(countPrefixed(tempDir, '.cookie.unreadable-'), 1, 'repeated failed reads must not pile up backups');

  assert.equal(second.writeSecretFile(cookieFile, 'MUSIC_U=new-session'), true);
  const third = loadStoreWithFakeSafeStorage(fake);
  assert.equal(third.readSecretFile(cookieFile), 'MUSIC_U=new-session', 'a new login must survive the next launch');
  third.encryptText('another-probe');
  assert.equal(countPrefixed(tempDir, 'secret.key.unreadable-'), 1, 'a repaired key must not rotate again');
});

test('a backup key recovers older credentials and rewrites them under the repaired active key', (t) => {
  const { tempDir, keyFile } = setupTempKeyEnvironment(t);
  const fake = createFakeSafeStorage();
  const cookieFile = path.join(tempDir, '.cookie');

  const first = loadStoreWithFakeSafeStorage(fake);
  assert.equal(first.writeSecretFile(cookieFile, 'sessionid=before-transient-failure'), true);
  const oldCiphertext = fs.readFileSync(cookieFile, 'utf8');

  // Transient DPAPI failure while reading the existing key: the store must
  // rotate to a new key but keep the old key recoverable as a backup.
  fake.state.failDecrypt = true;
  const second = loadStoreWithFakeSafeStorage(fake);
  assert.ok(second.encryptText('probe').startsWith(second.PREFIX));
  assert.equal(countPrefixed(tempDir, 'secret.key.unreadable-'), 1);
  fake.state.failDecrypt = false;

  assert.equal(second.readSecretFile(cookieFile), 'sessionid=before-transient-failure');
  const migratedCiphertext = fs.readFileSync(cookieFile, 'utf8');
  assert.notEqual(migratedCiphertext, oldCiphertext, 'a backup-key read must re-encrypt with the active key');

  // Even if old key backups are gone, the migrated login must remain readable.
  for (const name of fs.readdirSync(tempDir).filter((item) => item.startsWith('secret.key.unreadable-'))) {
    fs.unlinkSync(path.join(tempDir, name));
  }
  const third = loadStoreWithFakeSafeStorage(fake);
  assert.equal(third.readSecretFile(cookieFile), 'sessionid=before-transient-failure');
  assert.equal(fs.existsSync(keyFile), true);
});

test('a readable historical key is promoted before rotating when the active key wrapper is broken', (t) => {
  const { tempDir, keyFile } = setupTempKeyEnvironment(t);
  const fake = createFakeSafeStorage();
  const cookieFile = path.join(tempDir, '.cookie');

  const first = loadStoreWithFakeSafeStorage(fake);
  assert.equal(first.writeSecretFile(cookieFile, 'MUSIC_U=still-readable'), true);
  fs.copyFileSync(keyFile, path.join(tempDir, 'secret.key.unreadable-1790000000000-1.enc'));
  fs.writeFileSync(keyFile, JSON.stringify({
    version: 1,
    key: Buffer.from('wrapped-by-a-lost-dpapi-context').toString('base64'),
  }), 'utf8');

  const second = loadStoreWithFakeSafeStorage(fake);
  assert.equal(second.readSecretFile(cookieFile), 'MUSIC_U=still-readable');
  assert.equal(countPrefixed(tempDir, 'secret.key.unreadable-'), 1,
    'promoting the valid backup must not create another unreadable key backup');
  assert.equal(fs.readFileSync(cookieFile, 'utf8').startsWith(second.PREFIX), true);
  const third = loadStoreWithFakeSafeStorage(fake);
  assert.equal(third.readSecretFile(cookieFile), 'MUSIC_U=still-readable');
});
