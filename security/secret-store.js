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

function loadKey() {
  if (cachedKey) return cachedKey;
  if (!encryptionAvailable()) return null;
  const file = secretKeyFile();
  let keyBase64 = '';
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (doc && doc.version === KEY_VERSION && doc.key) {
      keyBase64 = safeStorage.decryptString(Buffer.from(doc.key, 'base64'));
    }
  } catch (_) { }
  let key = null;
  try {
    key = keyBase64 ? Buffer.from(keyBase64, 'base64') : null;
  } catch (_) {
    key = null;
  }
  if (!key || key.length !== 32) {
    key = crypto.randomBytes(32);
    try {
      const wrapped = safeStorage.encryptString(key.toString('base64')).toString('base64');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ version: KEY_VERSION, key: wrapped }), { encoding: 'utf8', mode: 0o600 });
    } catch (_) {
      return null;
    }
  }
  cachedKey = key;
  return key;
}

function encryptText(value) {
  const text = String(value == null ? '' : value);
  if (!text || !encryptionAvailable()) return text;
  try {
    const key = loadKey();
    if (!key) return text;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return PREFIX + Buffer.concat([iv, tag, body]).toString('base64');
  } catch (_) {
    return text;
  }
}

function decryptText(value) {
  const raw = String(value == null ? '' : value);
  if (!raw.startsWith(PREFIX)) return raw;
  if (!encryptionAvailable()) return '';
  try {
    const key = loadKey();
    if (!key) return '';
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
          if (encrypted && encrypted !== raw) fs.writeFileSync(file, encrypted, 'utf8');
        } catch (_) { }
      }
      return raw;
    }
    return decryptText(raw);
  } catch (_) {
    return '';
  }
}

function writeSecretFile(file, value) {
  try {
    if (!file) return false;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, encryptText(value), 'utf8');
    return true;
  } catch (_) {
    return false;
  }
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
