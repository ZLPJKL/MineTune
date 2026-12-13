'use strict';

// Focused authentication bridge ported from
// Wx2yZx/Mineradio-Qishui-QR-Login revision
// aaadaab7d011714f94fbe45b382ba8dcc7cf17b9 (GPL-3.0-only).

const fs = require('fs');
const os = require('os');
const path = require('path');
const secretStore = require('./security/secret-store');
const qishuiAuthV6 = require('./qishui-auth-v6');

const DEFAULT_CONFIG_FILE = path.join(__dirname, '.qishui-qr-login.json');

function defaultConfig() {
  return {
    deviceId: '',
    installId: '',
    verifyPortraitId: '',
    computerName: os.hostname() || 'Windows-PC',
    cookie: '',
    msToken: '',
  };
}

function readConfig(file) {
  try {
    if (!file || !fs.existsSync(file)) return defaultConfig();
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const encrypted = raw.startsWith(secretStore.PREFIX);
    const text = encrypted ? secretStore.decryptText(raw) : raw;
    if (!text) {
      if (encrypted) {
        // The ciphertext is still potentially recoverable (a rotated
        // secret.key, another Windows account, or a transient DPAPI failure).
        // Keep one copy before any later write can overwrite it with defaults;
        // repeated launches must not pile up backups of the same file.
        try {
          const base = path.basename(file);
          const alreadyBackedUp = fs.readdirSync(path.dirname(file))
            .some((name) => name.startsWith(base + '.unreadable-'));
          if (alreadyBackedUp) {
            console.warn('[QishuiQrLogin] config could not be decrypted; an earlier backup is kept');
          } else {
            const backup = file + '.unreadable-' + Date.now() + '.enc';
            fs.copyFileSync(file, backup);
            console.warn('[QishuiQrLogin] config could not be decrypted; kept a copy at', backup);
          }
        } catch (error) {
          console.warn('[QishuiQrLogin] config could not be decrypted:', error && error.message || error);
        }
      }
      return defaultConfig();
    }
    const parsed = JSON.parse(text);
    if (!encrypted && secretStore.encryptionAvailable()) {
      try {
        fs.writeFileSync(file, secretStore.encryptText(text), 'utf8');
      } catch (_) { }
    }
    return { ...defaultConfig(), ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch (error) {
    console.warn('[QishuiQrLogin] ignored invalid config:', error && error.message || error);
    return defaultConfig();
  }
}

function writeConfig(file, value) {
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Write-then-rename so a crash or a full disk cannot leave a half-written
  // config that reads back as "logged out".
  const tempFile = file + '.tmp';
  fs.writeFileSync(tempFile, secretStore.encryptText(JSON.stringify(value, null, 2)), 'utf8');
  fs.renameSync(tempFile, file);
}

function hasLoginCookie(cookie) {
  return /(?:^|;\s*)(?:sessionid|sessionid_ss|sid_guard|sid_tt)=[^;\s]+/i.test(String(cookie || ''));
}

function createQishuiQrLoginBridge(options) {
  options = options && typeof options === 'object' ? options : {};
  const auth = options.auth || qishuiAuthV6;
  const configFile = options.configFile || process.env.QISHUI_QR_CONFIG_FILE || DEFAULT_CONFIG_FILE;
  let config = {
    ...readConfig(configFile),
    ...(options.initialConfig && typeof options.initialConfig === 'object' ? options.initialConfig : {}),
  };
  let qrGeneration = 0;
  let activeQrToken = '';
  let confirmedQrToken = '';
  let confirmedQrResult = null;
  let qrPending = false;

  function getConfig() {
    return { ...config };
  }

  function updateConfig(partial) {
    partial = partial && typeof partial === 'object' ? partial : {};
    config = { ...config, ...partial };
    writeConfig(configFile, config);
    return getConfig();
  }

  auth.configure({ getConfig, updateConfig });

  async function createQrCode() {
    const generation = ++qrGeneration;
    activeQrToken = '';
    confirmedQrToken = '';
    confirmedQrResult = null;
    qrPending = true;
    let result;
    try {
      result = await auth.getQrCode();
      const data = result && result.data || {};
      if (!data.token || !data.qrcode) {
        const error = new Error('QISHUI_QR_PAYLOAD_INCOMPLETE');
        error.code = 'QISHUI_QR_PAYLOAD_INCOMPLETE';
        throw error;
      }
      if (generation !== qrGeneration) {
        const error = new Error('QISHUI_QR_REPLACED');
        error.code = 'QISHUI_QR_REPLACED';
        throw error;
      }
      activeQrToken = String(data.token);
      return result;
    } catch (error) {
      // A failed attempt must not leave the bridge stuck in "waiting for scan":
      // getStatus() derives loggedIn from !qrPending, so a stale pending flag
      // would hide an already valid cookie until the app restarts.
      if (generation === qrGeneration) qrPending = false;
      throw error;
    }
  }

  async function checkQrConnect(token) {
    token = String(token || '').trim();
    if (!token) {
      const error = new Error('QISHUI_QR_TOKEN_REQUIRED');
      error.code = 'QISHUI_QR_TOKEN_REQUIRED';
      throw error;
    }
    if (token !== activeQrToken) {
      return { message: 'error', data: { error_code: 2, status: 'expired', confirmed: false } };
    }
    if (confirmedQrToken === token && confirmedQrResult) return confirmedQrResult;
    const generation = qrGeneration;
    const result = await auth.checkQrConnect(token);
    const data = result && result.data || {};
    const confirmed = generation === qrGeneration && token === activeQrToken &&
      Number(data.error_code) === 0 &&
      (String(data.status) === '3' || String(data.status) === 'confirmed' || !!data.session_cookie) &&
      hasLoginCookie(config.cookie);
    if (confirmed) {
      confirmedQrToken = token;
      qrPending = false;
      confirmedQrResult = { ...result, data: { ...data, confirmed: true } };
      return confirmedQrResult;
    }
    return { ...result, data: { ...data, confirmed } };
  }

  function getCookie() {
    return String(config.cookie || '').trim();
  }

  function getStatus() {
    const cookie = getCookie();
    return {
      provider: 'qishui',
      loggedIn: !qrPending && hasLoginCookie(cookie),
      cookieReady: hasLoginCookie(cookie),
      qrPending,
      qrConfirmed: !!activeQrToken && confirmedQrToken === activeQrToken,
      deviceId: String(config.deviceId || ''),
      msTokenReady: !!config.msToken,
      configFile,
    };
  }

  async function clear() {
    qrGeneration += 1;
    activeQrToken = '';
    confirmedQrToken = '';
    confirmedQrResult = null;
    qrPending = false;
    await auth.clear();
    updateConfig({ cookie: '', msToken: '' });
    return getStatus();
  }

  return {
    createQrCode,
    checkQrConnect,
    getCookie,
    getStatus,
    clear,
    _test: { getConfig, updateConfig, configFile },
  };
}

const bridge = createQishuiQrLoginBridge();

module.exports = Object.assign(bridge, {
  createQishuiQrLoginBridge,
  hasLoginCookie,
});
