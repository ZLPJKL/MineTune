'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createQishuiQrLoginBridge, hasLoginCookie } = require('../qishui-qr-login');
const { officialScanUrl, officialQrRedirectUrl } = require('../qishui-auth-v6');

test('Qishui Passport QR bridge persists a confirmed official web session and clears it', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-qishui-passport-'));
  const configFile = path.join(tempDir, 'qishui-qr.json');
  let hooks = null;
  let clearCount = 0;
  let pollCount = 0;
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  const auth = {
    configure(value) {
      hooks = value;
    },
    async getQrCode() {
      return {
        message: 'success',
        data: {
          token: 'official-passport-token',
          qrcode: 'data:image/png;base64,TEST',
          qrcode_index_url: 'https://api.qishui.com/passport/web/get_qrcode/?token=official-passport-token',
        },
      };
    },
    async checkQrConnect(token) {
      pollCount++;
      assert.equal(token, 'official-passport-token');
      hooks.updateConfig({
        deviceId: '386088-device',
        installId: '386088-install',
        cookie: 'sessionid=official-session; sessionid_ss=official-session',
        msToken: 'signed-ms-token',
      });
      return { message: 'success', data: { error_code: 0, status: '3' } };
    },
    async clear() {
      clearCount += 1;
    },
  };

  const bridge = createQishuiQrLoginBridge({ auth, configFile });
  const qr = await bridge.createQrCode();
  assert.equal(qr.data.token, 'official-passport-token');

  const confirmed = await bridge.checkQrConnect(qr.data.token);
  assert.equal(confirmed.data.confirmed, true);
  assert.equal((await bridge.checkQrConnect(qr.data.token)).data.confirmed, true);
  assert.equal(pollCount, 1, 'account verification retries reuse a confirmed QR without consuming its upstream token again');
  assert.equal(bridge.getStatus().loggedIn, true);
  assert.match(bridge.getCookie(), /sessionid=official-session/);
  const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.equal(saved.deviceId, '386088-device');
  assert.equal(saved.installId, '386088-install');
  assert.equal(saved.msToken, 'signed-ms-token');

  await bridge.clear();
  assert.equal(clearCount, 1);
  assert.equal(bridge.getStatus().loggedIn, false);
  const cleared = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.equal(cleared.cookie, '');
  assert.equal(cleared.msToken, '');
  assert.equal(cleared.deviceId, '386088-device');
});

test('an old saved cookie or superseded QR poll cannot confirm a new login', async t => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-qishui-qr-scope-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  let nextToken = 0;
  let finishPoll;
  const auth = {
    configure() {},
    async getQrCode() { return { data: { token: 'qr-' + (++nextToken), qrcode: 'data:image/png;base64,TEST' } }; },
    checkQrConnect() { return new Promise(resolve => { finishPoll = resolve; }); },
    async clear() {},
  };
  const bridge = createQishuiQrLoginBridge({ auth, configFile: path.join(tempDir, 'login.json'),
    initialConfig: { cookie: 'sessionid=old-saved-fixture' } });
  const first = await bridge.createQrCode();
  assert.equal(bridge.getStatus().loggedIn, false, 'existing cookie is not a fresh QR confirmation');
  assert.equal(bridge.getStatus().cookieReady, true, 'starting QR login preserves the saved account');
  const poll = bridge.checkQrConnect(first.data.token);
  const second = await bridge.createQrCode();
  finishPoll({ data: { error_code: 0, status: '3' } });
  assert.equal((await poll).data.confirmed, false);
  assert.equal(bridge.getStatus().qrConfirmed, false);
  assert.equal(bridge.getStatus().loggedIn, false);
  assert.equal((await bridge.checkQrConnect(first.data.token)).data.status, 'expired');
  const waiting = bridge.checkQrConnect(second.data.token);
  finishPoll({ data: { error_code: 0, status: 'new' } });
  assert.equal((await waiting).data.confirmed, false);
  assert.equal(bridge.getStatus().loggedIn, false);
  assert.equal(hasLoginCookie('sessionid=; sid_tt= '), false);
});

test('a failed browser-storage clear still wipes the persisted QR credential', async t => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-qishui-clear-'));
  const configFile = path.join(tempDir, 'qishui-qr.json');
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  let hooks = null;
  const auth = {
    configure(value) { hooks = value; },
    async getQrCode() { return { data: { token: 'clear-failure-token', qrcode: 'data:image/png;base64,TEST' } }; },
    async checkQrConnect() {
      hooks.updateConfig({ cookie: 'sessionid=clear-failure-session', msToken: 'signed-ms-token' });
      return { data: { error_code: 0, status: '3' } };
    },
    async clear() { throw new Error('storage clear failed'); },
  };
  const bridge = createQishuiQrLoginBridge({ auth, configFile });
  const qr = await bridge.createQrCode();
  await bridge.checkQrConnect(qr.data.token);
  assert.equal(bridge.getStatus().loggedIn, true);
  await assert.rejects(bridge.clear(), /storage clear failed/);
  assert.equal(bridge.getStatus().loggedIn, false);
  assert.equal(bridge.getStatus().cookieReady, false);
  const cleared = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.equal(cleared.cookie, '');
  assert.equal(cleared.msToken, '');
});

test('Qishui QR uses the exact server-issued URL and only follows official login redirects', () => {
  const issued = 'https://api.qishui.com/passport/web/get_qrcode/?token=official-token&next=https%3A%2F%2Fapi.qishui.com';
  assert.equal(officialScanUrl(issued), issued, 'the QR must encode qrcode_index_url unchanged for the mobile scanner');
  assert.throws(() => officialScanUrl('http://api.qishui.com/passport/web/get_qrcode/?token=x'), /不是官方安全地址/);
  assert.throws(() => officialScanUrl('https://evil.example/passport/web/get_qrcode/?token=x'), /不是官方安全地址/);
  assert.throws(() => officialScanUrl('https://api.qishui.com/passport/web/get_qrcode/'), /缺少 token/);

  for (const url of [
    'https://www.qishui.com/login/callback?code=fixture',
    'https://api.qishui.com/passport/web/callback?token=fixture',
    'https://qishui.douyin.com/s/fixture',
  ]) {
    assert.equal(officialQrRedirectUrl(url), new URL(url).href);
  }
  for (const url of [
    '',
    'http://www.qishui.com/login',
    'https://evil.example/login',
    'https://api.qishui.com.evil.example/login',
    'https://user:password@www.qishui.com/login',
  ]) {
    assert.equal(officialQrRedirectUrl(url), '');
  }
});

test('Qishui login product surface uses only the signed Passport QR flow', () => {
  const root = path.resolve(__dirname, '..');
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'desktop/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'desktop/preload.js'), 'utf8');
  const ui = fs.readFileSync(path.join(root, 'public/js/modules/08-account/03-login-modal-flows.js'), 'utf8');
  const auth = fs.readFileSync(path.join(root, 'qishui-auth-v6.js'), 'utf8');
  const hostPage = fs.readFileSync(path.join(root, 'qishui-auth-v6/security_host.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/index.css'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

  assert.match(server, /require\('\.\/qishui-qr-login'\)/);
  assert.match(server, /\/api\/qishui\/login\/qrcode/);
  assert.match(server, /\/api\/qishui\/login\/check/);
  assert.doesNotMatch(server, /pn === '\/api\/qishui\/login\/token'/);
  assert.doesNotMatch(server, /pn === '\/api\/qishui\/login\/cookie'/);

  assert.match(ui, /请使用抖音 App 扫码并确认登录/);
  assert.match(ui, /pollQishuiQr/);
  assert.match(ui, /\/api\/qishui\/login\/qrcode/);
  assert.match(ui, /\/api\/qishui\/login\/check/);
  assert.doesNotMatch(ui, /读取本机汽水|本机会话|Token 导入|submitQishuiTokenLogin/);
  assert.doesNotMatch(ui, /openQishuiMusicLogin/);

  assert.doesNotMatch(main, /ipcMain\.handle\('qishui-music-open-login'/);
  assert.doesNotMatch(preload, /openQishuiMusicLogin/);
  assert.match(main, /await qishuiQrLogin\.clear\(\)/);

  assert.match(auth, /show:\s*false/);
  assert.match(auth, /persist:minetune-qishui-auth-v6/);
  assert.match(auth, /a_bogus/);
  assert.match(auth, /\/passport\/web\/get_qrcode\//);
  assert.match(auth, /\/passport\/web\/check_qrconnect\//);
  assert.match(auth, /secondVerify/);
  assert.match(hostPage, /xhr\.withCredentials\s*=\s*true/);
  assert.match(auth, /officialScanUrl\(data\.qrcode_index_url\)/);
  assert.doesNotMatch(auth, /light\/invoke\/scan_login/, 'the official QR URL must not be rewritten to the light scan endpoint');
  assert.match(auth, /async followQrLoginRedirect\(envelope, data, generation\)/);
  assert.match(auth, /authSession\.fetch\(target,/);
  assert.match(auth, /redirect:\s*'follow'/);
  assert.match(auth, /credentials:\s*'include'/);
  assert.match(auth, /const origin = cors && cors\.origin \? cors\.origin : localOrigin/);
  assert.match(auth, /color:\s*\{\s*dark:\s*'#111111',\s*light:\s*'#efece4'\s*\}/);
  assert.match(auth, /margin:\s*3,\s*\n\s*width:\s*480/);
  assert.match(ui, /shell\.classList\.toggle\('qishui-preview', isQishui\)/);
  assert.match(css, /\.login-auth-drawer \.qr-shell\.qishui-preview\s*\{[\s\S]{0,180}?background:\s*#efece4/);
  assert.match(css, /\.login-auth-drawer \.qr-shell\.qishui-preview #qr-img\s*\{[\s\S]{0,280}?background:\s*#efece4/);
  assert.match(css, /\.login-auth-drawer \.qr-shell\.qishui-preview #qr-img\s*\{[\s\S]{0,280}?box-shadow:\s*none/);
  assert.match(css, /\.login-auth-drawer \.qr-shell\.qishui-preview #qr-img\s*\{[\s\S]{0,280}?filter:\s*none/);
  assert.match(
    auth,
    /async function clear\(\)[\s\S]{0,420}session\.fromPartition\(AUTH_PARTITION\)[\s\S]{0,260}clearStorageData/,
    'logout must clear the persistent official auth partition even before the signing runtime is initialized'
  );

  assert.ok(pkg.build.files.includes('qishui-auth-v6.js'));
  assert.ok(pkg.build.files.includes('qishui-qr-login.js'));
  assert.ok(pkg.build.files.includes('qishui-auth-v6/**/*'));
});
