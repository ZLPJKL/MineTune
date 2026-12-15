'use strict';

// At-rest protection for provider cookies.
//
// The server module is required from Electron's main process, so safeStorage
// (Windows DPAPI on Windows) is available there. When the module is loaded by a
// plain Node process (tests, `node server.js`), safeStorage is absent and the
// helpers deliberately fall back to plain text so development keeps working.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PREFIX = 'MTENC1:';
const KEY_VERSION = 1;

let safeStorage = null;
try {
  const electron = require('electron');
  if (electron && electron.safeStorage) safeStorage = electron.safeStorage;
} catch (_) { }

function encryptionAvailable() {
  try {
    return !!(safeStorage && safeStorage.isEncryptionAvailable());
  } catch (_) {
    return false;
  }
}

function secretKeyFile() {
  const explicit = String(process.env.MINETUNE_SECRET_KEY_FILE || '').trim();
  if (explicit) return explicit;
  const appData = process.env.APPDATA || path.join(process.env.USERPROFILE || process.cwd(), 'AppData', 'Roaming');
  return path.join(appData, 'MineTune', 'secret.key');
}

let cachedKey = null;
let cachedBackupKeys = null;

function unwrapKeyDocument(doc) {
  if (!doc || doc.version !== KEY_VERSION || typeof doc.key !== 'string' || !doc.key) return null;
  const keyBase64 = safeStorage.decryptString(Buffer.from(doc.key, 'base64'));
  const key = keyBase64 ? Buffer.from(keyBase64, 'base64') : null;
  return key && key.length === 32 ? key : null;
}

function storeKey(file, key) {
  if (!key || key.length !== 32) return null;
  const tempFile = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    const wrapped = safeStorage.encryptString(key.toString('base64')).toString('base64');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tempFile, JSON.stringify({ version: KEY_VERSION, key: wrapped }), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempFile, file);
  } catch (_) {
    try { fs.unlinkSync(tempFile); } catch (_) { }
    return null;
  }
  cachedKey = key;
  cachedBackupKeys = null;
  return key;
}

function storeNewKey(file) {
  return storeKey(file, crypto.randomBytes(32));
}

function preserveUnreadableKey(file) {
  try {
    if (!file || !fs.existsSync(file)) return '';
    const base = path.basename(file);
    const dir = path.dirname(file);
    const current = fs.readFileSync(file);
    for (const name of fs.readdirSync(dir)) {
      if (!name.startsWith(base + '.unreadable-')) continue;
      try {
        if (fs.readFileSync(path.join(dir, name)).equals(current)) {
          console.warn('[SecretStore] credential key could not be read; keeping existing backup:', name);
          return name;
        }
      } catch (_) { }
    }
    let backup = file + '.unreadable-' + Date.now() + '-' + process.pid + '.enc';
    let suffix = 0;
    while (fs.existsSync(backup)) {
      suffix += 1;
      backup = file + '.unreadable-' + Date.now() + '-' + process.pid + '-' + suffix + '.enc';
    }
    fs.copyFileSync(file, backup);
    console.warn('[SecretStore] credential key could not be read; kept a copy at', backup);
    return backup;
  } catch (error) {
    console.warn('[SecretStore] failed to preserve unreadable credential key:', error && error.message || error);
    return '';
  }
}

function loadKey() {
  if (cachedKey) return cachedKey;
  if (!encryptionAvailable()) return null;
  const file = secretKeyFile();
  if (!fs.existsSync(file)) return storeNewKey(file);
  let key = null;
  try {
    key = unwrapKeyDocument(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (_) {
    key = null;
  }
  if (key) {
    cachedKey = key;
    return key;
  }
  // If the primary wrapper is unreadable but a historical wrapped key still
  // opens, promote that key instead of rotating to a new random key. This
  // avoids a needless logout window after an interrupted key-file write.
  for (const backupKey of loadBackupKeys()) {
    if (storeKey(file, backupKey)) {
      console.warn('[SecretStore] restored an unreadable credential key from a previous backup');
      return backupKey;
    }
  }
  // No backup key is usable. Preserve the old key once, then rotate to a fresh
  // DPAPI-wrapped key; old credential ciphertexts are independently backed up
  // by readSecretFile before they are replaced.
  if (!preserveUnreadableKey(file)) return null;
  const rotated = storeNewKey(file);
  if (rotated) console.warn('[SecretStore] rotated an unreadable credential key so new logins can be saved');
  return rotated;
}

function loadBackupKeys() {
  if (cachedBackupKeys) return cachedBackupKeys;
  const keys = [];
  cachedBackupKeys = keys;
  if (!encryptionAvailable()) return keys;
  const file = secretKeyFile();
  const dir = path.dirname(file);
  const prefix = path.basename(file) + '.unreadable-';
  let names = [];
  try { names = fs.readdirSync(dir); } catch (_) { return keys; }
  for (const name of names.filter((item) => item.startsWith(prefix)).sort().reverse().slice(0, 32)) {
    try {
      const key = unwrapKeyDocument(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
      if (key) keys.push(key);
    } catch (_) { }
  }
  return keys;
}

function decryptWithKey(raw, key) {
  try {
    const payload = Buffer.from(raw.slice(PREFIX.length), 'base64');
    if (payload.length < 28) return '';
    const iv = payload.subarray(0, 12);
    const tag = payload.subarray(12, 28);
    const body = payload.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch (_) {
    return '';
  }
}

function encryptText(value) {
  const text = String(value == null ? '' : value);
  if (!text || !encryptionAvailable()) return text;
  try {
    const key = loadKey();
    if (!key) return null;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return PREFIX + Buffer.concat([iv, tag, body]).toString('base64');
  } catch (_) {
    return null;
  }
}

function decryptTextDetailed(value) {
  const raw = String(value == null ? '' : value);
  if (!raw.startsWith(PREFIX)) return { text: raw, usedBackupKey: false };
  if (!encryptionAvailable()) return { text: '', usedBackupKey: false };
  const activeKey = loadKey();
  if (activeKey) {
    const text = decryptWithKey(raw, activeKey);
    if (text) return { text, usedBackupKey: false };
  }
  for (const backupKey of loadBackupKeys()) {
    const text = decryptWithKey(raw, backupKey);
    if (text) return { text, usedBackupKey: true };
  }
  return { text: '', usedBackupKey: false };
}

function decryptText(value) {
  return decryptTextDetailed(value).text;
}

function preserveUnreadableSecret(file) {
  try {
    if (!file) return '';
    const base = path.basename(file);
    const dir = path.dirname(file);
    const names = fs.readdirSync(dir);
    const current = fs.readFileSync(file);
    for (const name of names) {
      if (!name.startsWith(base + '.unreadable-')) continue;
      try {
        if (fs.readFileSync(path.join(dir, name)).equals(current)) {
          console.warn('[SecretStore] encrypted credential could not be decrypted; keeping existing backup:', name);
          return name;
        }
      } catch (_) { }
    }
    let backup = file + '.unreadable-' + Date.now() + '-' + process.pid + '.enc';
    let suffix = 0;
    while (fs.existsSync(backup)) {
      suffix += 1;
      backup = file + '.unreadable-' + Date.now() + '-' + process.pid + '-' + suffix + '.enc';
    }
    fs.copyFileSync(file, backup);
    console.warn('[SecretStore] encrypted credential could not be decrypted; kept a copy at', backup);
    return backup;
  } catch (error) {
    console.warn('[SecretStore] failed to preserve unreadable credential:', error && error.message || error);
    return '';
  }
}

function writeEncryptedSecretFile(file, encrypted) {
  if (!file) return false;
  const tempFile = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tempFile, encrypted, 'utf8');
    fs.renameSync(tempFile, file);
    return true;
  } catch (_) {
    try { fs.unlinkSync(tempFile); } catch (_) { }
    return false;
  }
}

function readSecretFile(file) {
  try {
    if (!file || !fs.existsSync(file)) return '';
    const raw = String(fs.readFileSync(file, 'utf8') || '').trim();
    if (!raw) return '';
    if (!raw.startsWith(PREFIX)) {
      // Migrate a legacy plaintext credential on first read. If the write
      // fails we still return the original value so playback/login keeps working.
      if (encryptionAvailable()) {
        try {
          const encrypted = encryptText(raw);
          if (encrypted && encrypted !== raw) {
            writeEncryptedSecretFile(file, encrypted);
          }
        } catch (_) { }
      }
      return raw;
    }
    const detail = decryptTextDetailed(raw);
    if (!detail.text) {
      preserveUnreadableSecret(file);
      return '';
    }
    if (detail.usedBackupKey) {
      // A transient key failure caused a rotation, but the previous key is
      // still usable from its backup. Re-encrypt with the active key so this
      // session survives even after old key backups are later cleaned up.
      try {
        const encrypted = encryptText(detail.text);
        if (encrypted && encrypted !== raw) writeEncryptedSecretFile(file, encrypted);
      } catch (_) { }
    }
    return detail.text;
  } catch (_) {
    return '';
  }
}

function writeSecretFile(file, value) {
  if (!file) return false;
  const text = String(value == null ? '' : value);
  const encrypted = text ? encryptText(text) : '';
  if (encrypted == null) return false;
  return writeEncryptedSecretFile(file, encrypted);
}

module.exports = {
  PREFIX,
  encryptionAvailable,
  secretKeyFile,
  encryptText,
  decryptText,
  readSecretFile,
  writeSecretFile,
};
