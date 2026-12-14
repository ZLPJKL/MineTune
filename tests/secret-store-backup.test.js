'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readSecretFile } = require('../security/secret-store');

test('an unreadable encrypted credential is preserved once before being treated as logged out', (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-secret-backup-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const cookieFile = path.join(tempDir, '.cookie');
  const ciphertext = 'MTENC1:' + Buffer.from('not-decryptable-in-plain-node').toString('base64');
  fs.writeFileSync(cookieFile, ciphertext, 'utf8');

  assert.equal(readSecretFile(cookieFile), '');
  const backups = fs.readdirSync(tempDir).filter((name) => name.startsWith('.cookie.unreadable-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(tempDir, backups[0]), 'utf8'), ciphertext);

  assert.equal(readSecretFile(cookieFile), '');
  assert.equal(
    fs.readdirSync(tempDir).filter((name) => name.startsWith('.cookie.unreadable-')).length,
    1,
    'repeated reads must not pile up backup copies',
  );

  const rotatedCiphertext = 'MTENC1:' + Buffer.from('another-unreadable-ciphertext').toString('base64');
  fs.writeFileSync(cookieFile, rotatedCiphertext, 'utf8');
  assert.equal(readSecretFile(cookieFile), '');
  const rotatedBackups = fs.readdirSync(tempDir).filter((name) => name.startsWith('.cookie.unreadable-'));
  assert.equal(rotatedBackups.length, 2, 'a different unreadable ciphertext must get its own backup');
  assert.ok(
    rotatedBackups.some((name) => fs.readFileSync(path.join(tempDir, name), 'utf8') === rotatedCiphertext),
    'the rotated ciphertext must be recoverable',
  );
});
