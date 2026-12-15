'use strict';

// Focused authentication port from Wx2yZx/Mineradio-Qishui-QR-Login
// revision aaadaab7d011714f94fbe45b382ba8dcc7cf17b9 (GPL-3.0-only).
// This module intentionally owns only the official Passport Web QR flow.
// MineTune's catalogue, playlist and playback adapters remain in qishui-api.js.

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
// This bridge needs the real Electron main-process runtime (BrowserWindow +
// app + session). When server.js is started with plain node (or Electron is
// launched with ELECTRON_RUN_AS_NODE=1), require('electron') resolves to the
// npm stub that only exports the executable path, so destructuring produced
// `undefined` and the first app.isReady() call crashed with a bare TypeError.
// Detect the missing runtime once and fail with a coded error instead.
const electronRuntime = (() => {
  try {
    const loaded = require('electron');
    if (loaded && typeof loaded === 'object' && loaded.app && loaded.BrowserWindow && loaded.session) {
      return loaded;
    }
  } catch (_) {}
  return null;
})();
const hasElectronRuntime = !!electronRuntime;
const app = electronRuntime ? electronRuntime.app : null;
const BrowserWindow = electronRuntime ? electronRuntime.BrowserWindow : null;
const session = electronRuntime ? electronRuntime.session : null;
const QRCode = require('qrcode');

const API_BASE = 'https://api.qishui.com';
const AID = '386088';
const APP_VERSION = '3.5.2';
const SDK_VERSION = '2.4.13';
const VERIFY_SDK_VERSION = '1.0.29';
const SECURE_SDK_VERSION = '3.3.5';
const BDMS_VERSION = '1.0.0.41';
const AUTH_PARTITION = 'persist:minetune-qishui-auth-v6';
const OFFICIAL_BDMS_URL =
  'https://lf-headquarters-speed.yhgfb-cn-static.com/obj/rc-client-security/web/stable/1.0.0.41/bdms.js';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) SodaMusic/3.2.1 Chrome/136.0.7103.59 ' +
  'Electron/36.4.0-rs.22.release.main.1 TTElectron/36.4.0-rs.22.release.main.1 Safari/537.36';

const ASSET_DIR = path.join(__dirname, 'qishui-auth-v6');
const ASSETS = new Map([
  ['security_seed.html', 'text/html; charset=utf-8'],
  ['security_host.html', 'text/html; charset=utf-8'],
  ['react.js', 'text/javascript; charset=utf-8'],
  ['react-dom.js', 'text/javascript; charset=utf-8'],
  ['sdk-glue.js', 'text/javascript; charset=utf-8'],
  ['bdms.js', 'text/javascript; charset=utf-8'],
]);

let getConfig = null;
let updateConfig = null;
let runtime = null;

function configure(hooks) {
  getConfig = hooks && hooks.getConfig;
  updateConfig = hooks && hooks.updateConfig;
}

function randomDigits(length, firstMax = 9) {
  let value = String(crypto.randomInt(1, Math.max(2, firstMax + 1)));
  while (value.length < length) value += String(crypto.randomInt(0, 10));
  return value;
}

function ensureIdentity() {
  if (typeof getConfig !== 'function' || typeof updateConfig !== 'function') {
    throw new Error('Qishui V6 auth runtime is not configured');
  }
  const config = getConfig();
  const patch = {};
  if (!config.deviceId) patch.deviceId = randomDigits(16, 8);
  if (!config.installId) patch.installId = randomDigits(15, 8);
  if (!config.verifyPortraitId) patch.verifyPortraitId = crypto.randomUUID() + '.login';
  if (!config.computerName) patch.computerName = os.hostname() || 'Windows-PC';
  if (Object.keys(patch).length) {
    try {
      updateConfig(patch);
    } catch (error) {
      console.warn('[QishuiAuth] identity metadata could not be persisted; continuing in memory:', error && error.message || error);
    }
  }
  const current = getConfig();
  return {
    deviceId: String(current.deviceId),
    installId: String(current.installId),
    verifyPortraitId: String(current.verifyPortraitId),
    computerName: String(current.computerName || 'Windows-PC'),
  };
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function normalizeBizParams(value) {
  if (!value) return {};
  let source = value;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch (_) {
      const parsed = new URLSearchParams(source);
      return Object.fromEntries(parsed.entries());
    }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('二次验证 biz_params 格式无效');
  }
  const result = {};
  for (const [key, item] of Object.entries(source)) {
    if (item == null) continue;
    result[String(key)] = typeof item === 'object' ? JSON.stringify(item) : String(item);
  }
  return result;
}

function mergeDecision(envelope) {
  const data = envelope && envelope.data && typeof envelope.data === 'object' ? envelope.data : {};
  const decision = { ...(envelope || {}), ...data };
  delete decision.data;
  return decision;
}

function officialScanUrl(indexUrl) {
  const raw = String(indexUrl || '').trim();
  let source;
  try {
    source = new URL(raw);
  } catch (_) {
    throw new Error('qrcode_index_url 无效');
  }
  const host = source.hostname.toLowerCase();
  const officialHost = host === 'qishui.com' || host.endsWith('.qishui.com')
    || host === 'douyin.com' || host.endsWith('.douyin.com');
  if (source.protocol !== 'https:' || source.username || source.password || !officialHost) {
    throw new Error('qrcode_index_url 不是官方安全地址');
  }
  if (!source.searchParams.get('token')) throw new Error('qrcode_index_url 缺少 token');
  // The official mobile scanner expects this URL byte-for-byte. Rewriting it
  // to the light scan_login endpoint makes confirmation stay on "scanned"
  // until the QR expires.
  return raw;
}

function officialQrRedirectUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  let target;
  try {
    target = new URL(raw);
  } catch (_) {
    return '';
  }
  if (target.protocol !== 'https:' || target.username || target.password) return '';
  const host = target.hostname.toLowerCase();
  const officialHost = host === 'qishui.com' || host.endsWith('.qishui.com')
    || host === 'douyin.com' || host.endsWith('.douyin.com');
  return officialHost ? target.href : '';
}

function parseCookieString(raw) {
  const result = {};
  String(raw || '').split(';').forEach(pair => {
    const index = pair.indexOf('=');
    if (index > 0) result[pair.slice(0, index).trim()] = pair.slice(index + 1).trim();
  });
  return result;
}

function buildCookieString(values) {
  return Object.entries(values)
    .filter(([name]) => name)
    .map(([name, value]) => name + '=' + value)
    .join('; ');
}

class QishuiAuthRuntime {
  constructor() {
    this.window = null;
    this.authSession = null;
    this.assetServer = null;
    this.assetBase = '';
    this.assetToken = crypto.randomBytes(18).toString('hex');
    this.msToken = '';
    this.browserInfo = null;
    this.lastPassportRequest = null;
    this.initializing = null;
    this.destroying = false;
    this.mfaInFlight = false;
    this.mfaNetworkLog = [];
    this.qrGeneration = 0;
    this.corsOrigins = new Map();
  }

  async initialize() {
    if (this.window && !this.window.isDestroyed() && this.browserInfo && this.msToken) return true;
    if (this.initializing) return this.initializing;
    this.initializing = this._initialize().catch((error) => {
      try {
        const failedWindow = this.window;
        this.window = null;
        if (failedWindow && !failedWindow.isDestroyed()) {
          this.destroying = true;
          failedWindow.destroy();
          this.destroying = false;
        }
      } catch (_) { }
      this.browserInfo = null;
      this.msToken = '';
      throw error;
    }).finally(() => { this.initializing = null; });
    return this.initializing;
  }

  async _startAssetServer() {
    if (this.assetServer) return;
    this.assetServer = http.createServer((request, response) => {
      try {
        const url = new URL(request.url, 'http://127.0.0.1');
        const prefix = '/' + this.assetToken + '/';
        if (!url.pathname.startsWith(prefix)) {
          response.writeHead(404).end('not found');
          return;
        }
        const name = url.pathname.slice(prefix.length);
        const type = ASSETS.get(name);
        if (!type) {
          response.writeHead(404).end('not found');
          return;
        }
        const file = path.join(ASSET_DIR, name);
        if (!fs.existsSync(file)) {
          response.writeHead(500).end('missing auth asset');
          return;
        }
        response.writeHead(200, {
          'Content-Type': type,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        fs.createReadStream(file).pipe(response);
      } catch (_) {
        response.writeHead(500).end('asset error');
      }
    });
    await new Promise((resolve, reject) => {
      this.assetServer.once('error', reject);
      this.assetServer.listen(0, '127.0.0.1', resolve);
    });
    const address = this.assetServer.address();
    this.assetBase = `http://127.0.0.1:${address.port}/${this.assetToken}/`;
  }

  _installSessionHooks() {
    const authSession = this.authSession;
    if (!authSession._minetuneLoginPermissionsConfigured) {
      authSession._minetuneLoginPermissionsConfigured = true;
      if (typeof authSession.setPermissionCheckHandler === 'function') authSession.setPermissionCheckHandler(() => false);
      if (typeof authSession.setPermissionRequestHandler === 'function') {
        authSession.setPermissionRequestHandler((_webContents, _permission, callback) => { callback(false); });
      }
      if (typeof authSession.setDisplayMediaRequestHandler === 'function') {
        authSession.setDisplayMediaRequestHandler((_request, callback) => { callback({}); });
      }
    }
    authSession.webRequest.onBeforeRequest(
      { urls: [OFFICIAL_BDMS_URL] },
      (_details, callback) => callback({ redirectURL: this.assetBase + 'bdms.js' }),
    );
    // Keep webSecurity enabled for the verification window. The local
    // security_host page still calls the official HTTPS APIs with XHR, so add
    // explicit CORS headers (including preflight) only for official domains
    // and remember the local origin for credentialed requests.
    const officialApiUrls = [
      'https://api.qishui.com/*',
      'https://verify.zijieapi.com/*',
      'https://auth.zijieapi.com/*',
      'https://*.qishui.com/*',
      'https://*.zijieapi.com/*',
    ];
    const setHeader = (headers, name, value) => {
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === name.toLowerCase()) delete headers[key];
      }
      headers[name] = [value];
    };
    authSession.webRequest.onHeadersReceived(
      { urls: officialApiUrls },
      (details, callback) => {
        const headers = { ...(details.responseHeaders || {}) };
        const cors = this.corsOrigins.get(details.id);
        const localOrigin = (() => {
          try { return new URL(this.assetBase).origin; } catch (_) { return '*'; }
        })();
        const origin = cors && cors.origin ? cors.origin : localOrigin;
        setHeader(headers, 'Access-Control-Allow-Origin', origin);
        setHeader(headers, 'Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        setHeader(headers, 'Access-Control-Allow-Headers', cors && cors.headers ? cors.headers : '*');
        setHeader(headers, 'Access-Control-Expose-Headers', '*');
        if (origin !== '*') setHeader(headers, 'Access-Control-Allow-Credentials', 'true');
        if (details.method === 'OPTIONS') setHeader(headers, 'Access-Control-Max-Age', '600');
        callback({ responseHeaders: headers });
      },
    );
    authSession.webRequest.onBeforeSendHeaders(
      { urls: officialApiUrls },
      (details, callback) => {
        const requestHeaders = details.requestHeaders || {};
        const origin = requestHeaders.Origin || requestHeaders.origin;
        if (/^http:\/\/127\.0\.0\.1:\d+$/.test(String(origin || ''))) {
          const requestedHeaders = requestHeaders['Access-Control-Request-Headers']
            || requestHeaders['access-control-request-headers']
            || '';
          this.corsOrigins.set(details.id, { origin: String(origin), headers: String(requestedHeaders || '*') });
        }
        if (details.url.startsWith(API_BASE + '/passport/')) {
          this.lastPassportRequest = {
            method: details.method,
            url: details.url,
            requestHeaders: details.requestHeaders,
          };
        }
        callback({ requestHeaders: details.requestHeaders });
      },
    );
    const mfaUrls = ['https://api.qishui.com/passport/*', 'https://verify.zijieapi.com/passport/*'];
    const isMfaUrl = (value) => mfaUrls.some((pattern) => {
      const prefix = pattern.replace(/\*$/, '');
      return String(value || '').startsWith(prefix);
    });
    authSession.webRequest.onCompleted({ urls: officialApiUrls }, details => {
      this.corsOrigins.delete(details.id);
      if (!isMfaUrl(details.url)) return;
      this.mfaNetworkLog.push({ at: Date.now(), method: details.method, endpoint: this.safeEndpoint(details.url), statusCode: details.statusCode });
      if (this.mfaNetworkLog.length > 100) this.mfaNetworkLog.shift();
    });
    authSession.webRequest.onErrorOccurred({ urls: officialApiUrls }, details => {
      this.corsOrigins.delete(details.id);
      if (!isMfaUrl(details.url)) return;
      this.mfaNetworkLog.push({ at: Date.now(), method: details.method, endpoint: this.safeEndpoint(details.url), error: details.error });
      if (this.mfaNetworkLog.length > 100) this.mfaNetworkLog.shift();
    });
  }

  safeEndpoint(rawUrl) {
    try {
      const value = new URL(rawUrl);
      return value.origin + value.pathname;
    } catch (_) {
      return String(rawUrl || '').split('?')[0];
    }
  }

  async _initialize() {
    if (!hasElectronRuntime) {
      const error = new Error('汽水扫码登录需要在 MineTune 桌面端内运行，当前进程没有可用的 Electron 运行时。');
      error.code = 'QISHUI_QR_ELECTRON_REQUIRED';
      throw error;
    }
    if (!app.isReady()) await app.whenReady();
    ensureIdentity();
    await this._startAssetServer();
    this.authSession = session.fromPartition(AUTH_PARTITION);
    this._installSessionHooks();
    this.window = new BrowserWindow({
      show: false,
      width: 980,
      height: 760,
      minWidth: 760,
      minHeight: 600,
      title: '汽水音乐安全验证',
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      webPreferences: {
        partition: AUTH_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        backgroundThrottling: false,
      },
    });
    this.window.setMenuBarVisibility(false);
    this.window.webContents.setUserAgent(UA);
    const isAllowedAssetNavigation = (value) => String(value || '').startsWith(this.assetBase);
    this.window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.window.webContents.on('will-navigate', (event, url) => {
      if (isAllowedAssetNavigation(url)) return;
      event.preventDefault();
    });
    this.window.webContents.on('will-redirect', (event, url, isInPlace, isMainFrame) => {
      if (isMainFrame === false || isAllowedAssetNavigation(url)) return;
      event.preventDefault();
    });
    this.window.on('close', event => {
      if (this.destroying) return;
      event.preventDefault();
      this.window.webContents.executeJavaScript(
        'window.__qishuiCancelSecondVerify && window.__qishuiCancelSecondVerify()',
      ).catch(() => {});
      this.window.hide();
    });

    await this.window.loadURL(this.assetBase + 'security_seed.html');
    let storedToken = await this.window.webContents.executeJavaScript(
      `localStorage.getItem('xmsty') || localStorage.getItem('xmst') || ''`,
      true,
    );
    if (!/^[A-Za-z0-9_-]{118}==$/.test(String(storedToken || ''))) {
      storedToken = crypto.randomBytes(88).toString('base64url') + '==';
    }
    this.msToken = String(storedToken);
    await this.window.webContents.executeJavaScript(
      `localStorage.setItem('xmst', ${JSON.stringify(this.msToken)});
       localStorage.setItem('xmsty', ${JSON.stringify(this.msToken)}); true`,
      true,
    );
    await this.window.loadURL(this.assetBase + 'security_host.html');
    await this.waitForBdms();
    this.browserInfo = await this.window.webContents.executeJavaScript('window.__qishuiBrowserInfo()', true);
    try {
      updateConfig({ msToken: this.msToken });
    } catch (error) {
      console.warn('[QishuiAuth] QR metadata could not be persisted; continuing in memory:', error && error.message || error);
    }
    return true;
  }

  async waitForBdms(timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
      last = await this.window.webContents.executeJavaScript(`({
        glue: window._sdkGlueVersionMap && window._sdkGlueVersionMap.sdkGlueVersion,
        bdms: window._sdkGlueVersionMap && window._sdkGlueVersionMap.bdmsVersion,
        loaded: Boolean(window.bdms)
      })`);
      if (last && last.loaded && last.bdms) return last;
      await delay(100);
    }
    throw new Error('汽水安全组件初始化超时：bdms 1.0.0.41 未就绪');
  }

  commonParams(identity) {
    return {
      passport_jssdk_version: SDK_VERSION,
      passport_jssdk_type: 'normal',
      is_from_ttaccountsdk: '1',
      aid: AID,
      language: 'zh',
      account_sdk_source: 'web',
      p_js_v: SDK_VERSION,
      p_js_t: 'pro',
      p_zt: SECURE_SDK_VERSION,
      p_ver: VERIFY_SDK_VERSION,
      request_host: 'app%3A%2F%2Fresources',
      p_bd: BDMS_VERSION,
      biz_trace_id: crypto.randomBytes(4).toString('hex'),
      is_new_login: '1',
      is_from_iesaccountsaas: '1',
      device_id: identity.deviceId,
      install_id: identity.installId,
      did: identity.deviceId,
      iid: identity.installId,
      device_platform: 'PC',
      version_code: APP_VERSION,
      account_sdk_source_info: String(this.browserInfo.encrypted),
      msToken: this.msToken,
    };
  }

  requestHeaders(identity, bizTraceId) {
    const traceId = crypto.randomBytes(16).toString('hex');
    return {
      Accept: 'application/json, text/javascript',
      'User-Agent': UA,
      'x-tt-passport-verify-portrait': identity.verifyPortraitId,
      'x-tt-passport-trace-id': bizTraceId,
      'x-tt-trace-id': `00-${traceId}-${traceId.slice(0, 16)}-01`,
    };
  }

  async request(method, pathname, params, data) {
    await this.initialize();
    const identity = ensureIdentity();
    const query = { ...this.commonParams(identity), ...(params || {}) };
    const url = new URL(pathname, API_BASE);
    for (const [name, value] of Object.entries(query)) {
      if (value != null) url.searchParams.set(name, String(value));
    }
    const headers = this.requestHeaders(identity, query.biz_trace_id);
    let body = null;
    if (data != null) {
      body = new URLSearchParams();
      for (const [name, value] of Object.entries(data)) {
        if (value != null) body.set(name, typeof value === 'object' ? JSON.stringify(value) : String(value));
      }
      body = body.toString();
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      headers['x-ss-stub'] = crypto.createHash('md5').update(body).digest('hex').toUpperCase();
    }
    const payload = {
      method: String(method || 'GET').toUpperCase(),
      url: url.toString(),
      headers,
      body,
      timeout: 30000,
    };
    const response = await this.window.webContents.executeJavaScript(
      `window.__qishuiRequest(${JSON.stringify(payload)})`,
      true,
    );
    if (!response || response.status < 200 || response.status >= 400) {
      throw new Error(`汽水登录接口 HTTP ${response && response.status || 0}: ${String(response && response.body || '').slice(0, 300)}`);
    }
    let envelope;
    try {
      envelope = JSON.parse(response.body || '{}');
    } catch (_) {
      throw new Error('汽水登录接口返回了无效 JSON');
    }
    const signedUrl = String(this.lastPassportRequest && this.lastPassportRequest.url || '');
    let signedQuery;
    try {
      signedQuery = new URL(signedUrl).searchParams;
    } catch (_) {
      signedQuery = new URLSearchParams();
    }
    const aBogus = signedQuery.get('a_bogus') || '';
    const signedMsToken = signedQuery.get('msToken') || '';
    if (aBogus.length !== 44 || signedMsToken !== this.msToken) {
      throw new Error('汽水安全参数注入失败：a_bogus 或 msToken 缺失');
    }
    return envelope;
  }

  async getQrCode() {
    this.qrGeneration += 1;
    await this.initialize();
    const identity = ensureIdentity();
    const envelope = await this.request('GET', '/passport/web/get_qrcode/', {
      next: API_BASE,
      need_logo: 'false',
      need_short_url: 'false',
    });
    const data = envelope.data || {};
    if (envelope.message !== 'success' || Number(data.error_code) !== 0) {
      throw new Error(`二维码生成失败：code=${data.error_code} ${data.description || envelope.message || ''}`);
    }
    const scanUrl = officialScanUrl(data.qrcode_index_url);
    const qrDataUrl = await QRCode.toDataURL(scanUrl, {
      errorCorrectionLevel: 'M',
      margin: 3,
      width: 480,
      color: { dark: '#111111', light: '#efece4' },
    });
    envelope.data = { ...data, qrcode: qrDataUrl, scan_url: scanUrl };
    return envelope;
  }

  async secondVerify(decision, identity) {
    if (this.mfaInFlight) {
      const busy = new Error('汽水音乐安全验证正在进行中，请稍候');
      busy.code = 'QISHUI_MFA_BUSY';
      throw busy;
    }
    if (!this.window || this.window.isDestroyed()) {
      const unavailable = new Error('汽水音乐验证窗口不可用，请重新扫码');
      unavailable.code = 'QISHUI_AUTH_WINDOW_UNAVAILABLE';
      throw unavailable;
    }
    this.mfaInFlight = true;
    let timeout = null;
    try {
      this.mfaNetworkLog = [];
      this.window.setTitle('汽水音乐安全验证');
      this.window.setSize(980, 760);
      this.window.center();
      this.window.show();
      this.window.focus();
      return await Promise.race([
        this.window.webContents.executeJavaScript(
          `window.__qishuiSecondVerify(
          ${JSON.stringify(decision)},
          ${JSON.stringify({ generalParams: {
            device_id: identity.deviceId,
            install_id: identity.installId,
            did: identity.deviceId,
            iid: identity.installId,
            device_platform: 'PC',
            version_code: APP_VERSION,
          } })}
        )`,
          true,
        ),
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            const error = new Error('汽水音乐安全验证超时，请重试');
            error.code = 'QISHUI_MFA_TIMEOUT';
            reject(error);
          }, 120000);
        }),
      ]);
    } catch (error) {
      if (error && error.code === 'QISHUI_MFA_TIMEOUT' && this.window && !this.window.isDestroyed()) {
        this.window.webContents.executeJavaScript(
          'window.__qishuiCancelSecondVerify && window.__qishuiCancelSecondVerify()',
        ).catch(() => {});
      }
      throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
      this.mfaInFlight = false;
      if (this.window && !this.window.isDestroyed()) this.window.hide();
    }
  }

  async checkQrConnect(token) {
    const generation = this.qrGeneration;
    await this.initialize();
    const identity = ensureIdentity();
    const body = {
      need_logo: 'false',
      need_short_url: 'false',
      is_frontier: 'true',
      token: String(token || ''),
      is_new_login: '1',
      next: API_BASE,
    };
    let envelope = await this.request('POST', '/passport/web/check_qrconnect/', {}, body);
    let data = envelope.data || {};
    if (Number(data.error_code) === 2046) {
      const decision = mergeDecision(envelope);
      if (!decision.verify_portrait_id) decision.verify_portrait_id = identity.verifyPortraitId;
      const bizParams = normalizeBizParams(decision.biz_params);
      const verified = await this.secondVerify(decision, identity);
      if (!verified || verified.status !== true) {
        const error = new Error(verified && verified.message || '二次验证未完成');
        error.code = 'QISHUI_MFA_CANCELLED';
        throw error;
      }
      envelope = await this.request(
        'POST',
        '/passport/web/check_qrconnect/',
        { isResend: 'true' },
        { ...body, ...bizParams },
      );
      data = envelope.data || {};
      if (Number(data.error_code) === 2046) {
        throw new Error('二次验证已通过，但服务端仍返回 2046；请重新刷新二维码');
      }
    }
    if (generation === this.qrGeneration && Number(data.error_code) === 0 && (String(data.status) === '3' || String(data.status) === 'confirmed' || data.session_cookie)) {
      await this.followQrLoginRedirect(envelope, data, generation);
      if (generation === this.qrGeneration) await this.persistSessionCookies(data.session_cookie || '', generation);
    }
    return envelope;
  }

  async followQrLoginRedirect(envelope, data, generation) {
    if (generation !== this.qrGeneration) return false;
    const raw = (data && (data.redirect_url || data.redirectUrl))
      || (envelope && (envelope.redirect_url || envelope.redirectUrl))
      || '';
    const target = officialQrRedirectUrl(raw);
    if (!target) return false;
    try {
      // The confirmed login state lives in the signed browser session's cookie
      // jar, not in the check response body. Follow the official redirect in
      // that same session so its Set-Cookie headers are stored before we read
      // the qishui.com session cookies back into the encrypted config.
      const response = await this.authSession.fetch(target, {
        method: 'GET',
        redirect: 'follow',
        credentials: 'include',
      });
      try { if (response.body && typeof response.body.cancel === 'function') await response.body.cancel(); } catch (_) { }
      return generation === this.qrGeneration;
    } catch (error) {
      console.warn('[QishuiAuth] QR login redirect failed:', error && error.message || error);
      return false;
    }
  }

  async persistSessionCookies(sessionCookie, generation) {
    const current = {};
    const cookies = await this.authSession.cookies.get({});
    for (const cookie of cookies) {
      const domain = String(cookie.domain || '').replace(/^\./, '').toLowerCase();
      if (domain === 'qishui.com' || domain.endsWith('.qishui.com')) {
        current[cookie.name] = cookie.value;
      }
    }
    Object.assign(current, parseCookieString(sessionCookie));
    if (generation !== this.qrGeneration) return;
    updateConfig({ cookie: buildCookieString(current), msToken: this.msToken });
  }

  async clear() {
    this.qrGeneration += 1;
    let clearError = null;
    if (this.authSession) {
      try {
        await this.authSession.clearStorageData({
          storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'],
        });
      } catch (error) {
        clearError = error;
      }
      try { await this.authSession.flushStorageData(); } catch (_) {}
    }
    this.destroying = true;
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
    this.browserInfo = null;
    this.msToken = '';
    if (this.assetServer) {
      try {
        await new Promise(resolve => this.assetServer.close(resolve));
      } catch (error) {
        if (!clearError) clearError = error;
      }
    }
    this.assetServer = null;
    this.assetBase = '';
    this.assetToken = crypto.randomBytes(18).toString('hex');
    this.destroying = false;
    if (clearError) throw clearError;
  }
}

async function initSignEngine() {
  if (!runtime) runtime = new QishuiAuthRuntime();
  return runtime.initialize();
}

async function getQrCode() {
  await initSignEngine();
  return runtime.getQrCode();
}

async function checkQrConnect(token) {
  await initSignEngine();
  return runtime.checkQrConnect(token);
}

async function clear() {
  if (runtime) {
    await runtime.clear();
  } else {
    if (!app.isReady()) await app.whenReady();
    const authSession = session.fromPartition(AUTH_PARTITION);
    await authSession.clearStorageData({
      storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'],
    });
    try { await authSession.flushStorageData(); } catch (_) {}
  }
  runtime = null;
}

module.exports = {
  configure,
  initSignEngine,
  getQrCode,
  checkQrConnect,
  clear,
  officialScanUrl,
  officialQrRedirectUrl,
  constants: { API_BASE, AID, APP_VERSION, AUTH_PARTITION },
};
