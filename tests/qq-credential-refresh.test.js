'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const refresh = require('../qq-refresh-api');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const now = Date.UTC(2026, 11, 31, 6, 0, 0);

function qqCookie(ageHours, overrides) {
  const values = Object.assign({
    uin: '12345678',
    qqmusic_uin: '12345678',
    login_type: '1',
    tmeLoginType: '2',
    qm_keyst: 'OLD-MUSIC-KEY',
    qqmusic_key: 'OLD-MUSIC-KEY',
    p_skey: 'keep-this-cookie',
    psrf_qqrefresh_token: 'OLD-REFRESH-TOKEN',
    psrf_qqaccess_token: 'OLD-ACCESS-TOKEN',
    psrf_qqopenid: 'OPENID',
    psrf_qqunionid: 'UNIONID',
    psrf_access_token_expiresAt: '2000000000',
    psrf_musickey_createtime: String(Math.floor(now / 1000) - ageHours * 3600),
  }, overrides || {});
  return Object.keys(values).filter((key) => values[key] != null && values[key] !== '').map((key) => key + '=' + values[key]).join('; ');
}

function refreshResponse(musicId, extra) {
  return {
    code: 0,
    request: {
      code: 0,
      data: Object.assign({
        musickey: 'NEW-MUSIC-KEY',
        musicid: Number(musicId),
        str_musicid: String(musicId),
        openid: 'NEW-OPENID',
        unionid: 'NEW-UNIONID',
        refresh_token: 'NEW-REFRESH-TOKEN',
        access_token: 'NEW-ACCESS-TOKEN',
        expired_at: 2100000000,
        musickeyCreateTime: Math.floor(now / 1000),
        loginType: 2,
        encryptUin: 'NEW-EUIN',
        refresh_key: 'NEW-REFRESH-KEY',
      }, extra || {}),
    },
  };
}

test('QQ refresh is scheduled before the roughly three-day music ticket expires', () => {
  assert.equal(refresh.qqCredentialNeedsRefresh(qqCookie(1), now), false);
  assert.equal(refresh.qqCredentialNeedsRefresh(qqCookie(25), now), true);
  assert.equal(refresh.qqCredentialNeedsRefresh(qqCookie(25, { psrf_qqrefresh_token: '' }), now), false);
  assert.equal(refresh.qqCredentialNeedsRefresh(qqCookie(25, { qm_keyst: '', qqmusic_key: '' }), now), false);
  assert.equal(
    refresh.qqCredentialNeedsRefresh(qqCookie(100), now, { refreshAfterMs: 60 * 60 * 1000 }),
    true
  );
});

test('QQ refresh request uses the mobile LoginServer exchange with the saved refresh token', () => {
  const request = refresh.buildQQCredentialRefreshRequest(qqCookie(25));
  assert.ok(request);
  assert.equal(request.uin, '12345678');
  assert.equal(request.isWechat, false);
  assert.equal(request.urls[0], 'https://u.y.qq.com/cgi-bin/musicu.fcg');
  const body = JSON.parse(request.body);
  assert.equal(body.request.module, 'music.login.LoginServer');
  assert.equal(body.request.method, 'Login');
  assert.equal(body.request.param.loginMode, 2);
  assert.equal(body.request.param.musicid, 12345678);
  assert.equal(body.request.param.refresh_token, 'OLD-REFRESH-TOKEN');
  assert.equal(body.request.param.access_token, 'OLD-ACCESS-TOKEN');
  assert.equal(body.request.param.openid, 'OPENID');
  assert.equal(body.comm.ct, 11);
  assert.equal(body.comm.cv, 14090008);
  assert.equal(body.comm.tmeLoginType, 2);
  assert.equal(body.comm.authst, 'OLD-MUSIC-KEY');
  assert.equal(request.headers.Cookie, qqCookie(25));
  assert.equal(request.headers['Content-Length'], String(Buffer.byteLength(request.body)));
});

test('QQ refresh also builds the WeChat-style request without losing a large string music id', () => {
  const musicId = '1234567890123456789012345678901234567890123456789012345678901';
  const cookie = [
    'uin=12345678',
    'login_type=2',
    'tmeLoginType=1',
    'wxopenid=WX-OPENID',
    'wxuin=' + musicId,
    'qm_str_musicid=' + musicId,
    'qm_keyst=W_X-OLD-KEY',
    'qqmusic_key=W_X-OLD-KEY',
    'wxrefresh_token=WX-REFRESH-TOKEN',
    'wxunionid=WX-UNIONID',
  ].join('; ');
  const request = refresh.buildQQCredentialRefreshRequest(cookie);
  assert.ok(request);
  assert.equal(request.isWechat, true);
  const body = JSON.parse(request.body);
  assert.equal(body.request.param.openid, 'WX-OPENID');
  assert.equal(body.request.param.refresh_token, 'WX-REFRESH-TOKEN');
  assert.equal(body.request.param.str_musicid, musicId);
  assert.equal(body.request.param.musicid, undefined);
  assert.equal(body.comm.tmeLoginType, 1);

  const result = refresh.applyQQCredentialRefreshResponse(cookie, {
    code: 0,
    request: {
      code: 0,
      data: {
        musickey: 'W_X-NEW-KEY',
        str_musicid: musicId,
        refresh_token: 'WX-NEW-REFRESH',
        loginType: 1,
        musickeyCreateTime: Math.floor(now / 1000),
      },
    },
  }, now);
  assert.equal(result.ok, true);
  const parsed = refresh.parseQQCookieHeader(result.cookie);
  assert.equal(parsed.qm_keyst, 'W_X-NEW-KEY');
  assert.equal(parsed.wxuin, musicId);
  assert.equal(parsed.psrf_musickey_createtime, String(Math.floor(now / 1000)));
});

test('QQ refresh merges only validated same-account fields and preserves unrelated cookies', () => {
  const original = qqCookie(25);
  const result = refresh.applyQQCredentialRefreshResponse(original, refreshResponse('12345678'), now);
  assert.equal(result.ok, true);
  assert.equal(result.uin, '12345678');
  const parsed = refresh.parseQQCookieHeader(result.cookie);
  assert.equal(parsed.qm_keyst, 'NEW-MUSIC-KEY');
  assert.equal(parsed.qqmusic_key, 'NEW-MUSIC-KEY');
  assert.equal(parsed.psrf_qqrefresh_token, 'NEW-REFRESH-TOKEN');
  assert.equal(parsed.psrf_qqaccess_token, 'NEW-ACCESS-TOKEN');
  assert.equal(parsed.psrf_qqopenid, 'NEW-OPENID');
  assert.equal(parsed.psrf_qqunionid, 'NEW-UNIONID');
  assert.equal(parsed.psrf_access_token_expiresAt, '2100000000');
  assert.equal(parsed.psrf_musickey_createtime, String(Math.floor(now / 1000)));
  assert.equal(parsed.p_skey, 'keep-this-cookie');
  assert.equal(parsed.uin, '12345678');
  assert.equal(refresh.qqCredentialNeedsRefresh(result.cookie, now + 1000), false);

  const wrongAccount = refresh.applyQQCredentialRefreshResponse(original, refreshResponse('99999999'), now);
  assert.equal(wrongAccount.ok, false);
  assert.equal(wrongAccount.error, 'QQ_REFRESH_ACCOUNT_MISMATCH');
  assert.equal(Object.prototype.hasOwnProperty.call(wrongAccount, 'cookie'), false);

  const missingKey = refresh.applyQQCredentialRefreshResponse(original, refreshResponse('12345678', { musickey: '' }), now);
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.error, 'QQ_REFRESH_NO_MUSICKEY');

  const rejected = refresh.applyQQCredentialRefreshResponse(original, { code: 1000, request: { code: 1000 } }, now);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error, 'QQ_REFRESH_REJECTED');
});

test('status and playback refresh the ticket before using the saved QQ cookie', () => {
  const server = read('server.js');
  assert.match(server, /require\(['"]\.\/qq-refresh-api['"]\)/);
  const login = server.slice(server.indexOf('async function getQQLoginInfo('), server.indexOf('\nasync function qqGetJSON', server.indexOf('async function getQQLoginInfo(')));
  assert.match(login, /await ensureQQCredentialFresh\(\);\s*const cookieObj = qqCookieObject\(\)/);
  const playback = server.slice(server.indexOf('async function handleQQSongUrl('), server.indexOf('\nfunction ', server.indexOf('async function handleQQSongUrl(')));
  assert.match(playback, /await ensureQQCredentialFresh\(\);/);
  const ensure = server.slice(server.indexOf('async function ensureQQCredentialFresh('), server.indexOf('const qqCredentialRefreshTimer', server.indexOf('async function ensureQQCredentialFresh(')));
  assert.match(ensure, /saveQQCookie\(applied\.cookie\)/);
  assert.match(ensure, /if \(qqCookie !== attemptedCookie\) return false;/);
});

test('server refresh is single-flight and never overwrites a newer manual login', async () => {
  const server = read('server.js');
  const start = server.indexOf('let qqCredentialRefreshPromise = null;');
  const end = server.indexOf('\nconst qqCredentialRefreshTimer', start);
  assert.ok(start >= 0 && end > start);
  const actualCreatedAt = String(Math.floor(Date.now() / 1000) - 25 * 3600);
  const oldCookie = qqCookie(25, { psrf_musickey_createtime: actualCreatedAt });
  const currentResponse = () => refreshResponse('12345678', { musickeyCreateTime: Math.floor(Date.now() / 1000) });
  const state = { cookie: oldCookie, saved: '', calls: 0, release: null };
  let context;
  context = vm.createContext({
    qqCookie: state.cookie,
    qqCredentialNeedsRefresh: refresh.qqCredentialNeedsRefresh,
    buildQQCredentialRefreshRequest: refresh.buildQQCredentialRefreshRequest,
    applyQQCredentialRefreshResponse: refresh.applyQQCredentialRefreshResponse,
    parseJSONText: JSON.parse,
    console: { warn() {}, log() {} },
    requestText: async (url, options, body) => {
      state.calls += 1;
      state.url = url;
      state.headers = options.headers;
      state.body = JSON.parse(body);
      return await new Promise((resolve) => {
        state.release = () => resolve(JSON.stringify(currentResponse()));
      });
    },
    saveQQCookie: (cookie) => {
      state.saved = cookie;
      context.qqCookie = cookie;
      return true;
    },
  });
  vm.runInContext(server.slice(start, end) + '\nthis.ensureQQCredentialFresh = ensureQQCredentialFresh;', context);

  const first = context.ensureQQCredentialFresh();
  const second = context.ensureQQCredentialFresh();
  assert.equal(state.calls, 1, 'concurrent status and playback refreshes must share one network request');
  assert.ok(state.release);
  state.release();
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.match(state.saved, /qm_keyst=NEW-MUSIC-KEY/);
  assert.match(state.headers.Cookie, /psrf_qqrefresh_token=OLD-REFRESH-TOKEN/);
  assert.equal(state.url, 'https://u.y.qq.com/cgi-bin/musicu.fcg');

  const raceState = { cookie: oldCookie, saved: '', calls: 0, release: null };
  let raceContext;
  raceContext = vm.createContext({
    qqCookie: raceState.cookie,
    qqCredentialNeedsRefresh: refresh.qqCredentialNeedsRefresh,
    buildQQCredentialRefreshRequest: refresh.buildQQCredentialRefreshRequest,
    applyQQCredentialRefreshResponse: refresh.applyQQCredentialRefreshResponse,
    parseJSONText: JSON.parse,
    console: { warn() {}, log() {} },
    requestText: async () => {
      raceState.calls += 1;
      return await new Promise((resolve) => {
        raceState.release = () => resolve(JSON.stringify(currentResponse()));
      });
    },
    saveQQCookie: (cookie) => {
      raceState.saved = cookie;
      return true;
    },
  });
  vm.runInContext(server.slice(start, end) + '\nthis.ensureQQCredentialFresh = ensureQQCredentialFresh;', raceContext);
  const pendingRefresh = raceContext.ensureQQCredentialFresh();
  raceContext.qqCookie = 'uin=12345678; login_type=1; qm_keyst=MANUAL-NEW-KEY; psrf_musickey_createtime=' + Math.floor(Date.now() / 1000);
  raceState.release();
  assert.equal(await pendingRefresh, false);
  assert.equal(raceState.saved, '', 'an in-flight refresh must not overwrite a newer manual login');
  assert.match(raceContext.qqCookie, /MANUAL-NEW-KEY/);
});

test('server refresh stops after one failed attempt in the same session, then retries only for a changed credential', async () => {
  const server = read('server.js');
  const start = server.indexOf('let qqCredentialRefreshPromise = null;');
  const end = server.indexOf('\nconst qqCredentialRefreshTimer', start);
  const oldCookie = qqCookie(25, {
    psrf_musickey_createtime: String(Math.floor(Date.now() / 1000) - 25 * 3600),
  });
  const state = { cookie: oldCookie, calls: 0, fail: true };
  let context;
  context = vm.createContext({
    qqCookie: state.cookie,
    qqCredentialNeedsRefresh: refresh.qqCredentialNeedsRefresh,
    buildQQCredentialRefreshRequest: refresh.buildQQCredentialRefreshRequest,
    applyQQCredentialRefreshResponse: refresh.applyQQCredentialRefreshResponse,
    parseJSONText: JSON.parse,
    console: { warn() {}, log() {} },
    requestText: async () => {
      state.calls += 1;
      if (state.fail) return JSON.stringify({ code: 1000, request: { code: 1000 } });
      return JSON.stringify(refreshResponse('12345678', { musickeyCreateTime: Math.floor(Date.now() / 1000) }));
    },
    saveQQCookie: (cookie) => {
      state.saved = cookie;
      context.qqCookie = cookie;
      return true;
    },
  });
  vm.runInContext(server.slice(start, end) + '\nthis.ensureQQCredentialFresh = ensureQQCredentialFresh;', context);
  assert.equal(await context.ensureQQCredentialFresh(), false);
  assert.equal(state.calls, 1);
  assert.equal(await context.ensureQQCredentialFresh(), false);
  assert.equal(state.calls, 1, 'a rejected credential must not be retried during the same run');
  assert.equal(state.saved, undefined);

  context.qqCookie = oldCookie + '; extra=manual-change';
  state.fail = false;
  assert.equal(await context.ensureQQCredentialFresh(), true);
  assert.equal(state.calls, 2, 'a changed credential gets one fresh attempt');
  assert.match(state.saved, /qm_keyst=NEW-MUSIC-KEY/);
});

test('QQ badge distinguishes a missing playback authorization from membership sync', () => {
  const source = read('public/js/modules/08-account/01-login-modal-utils.js');
  const start = source.indexOf('function providerVipBadge');
  const end = source.indexOf('\nfunction providerAccountIdentity', start);
  const context = vm.createContext({
    platformStatus: () => null,
    providerVipLevel: (provider, status) => String(status.vipLevel || 'none'),
    providerMembershipNeedsSync: () => true,
    qqLoginNeedsAuthorizationRefresh: (status) => !!(status && status.loggedIn && (status.authorizationIncomplete || status.playbackKeyReady === false)),
    escHtml: String,
  });
  vm.runInContext(source.slice(start, end) + '\nthis.providerVipBadge = providerVipBadge;', context);
  const auth = context.providerVipBadge('qq', { loggedIn: true, authorizationIncomplete: true, playbackKeyReady: false, membershipKnown: false }, '', true);
  assert.match(auth, /需重登/);
  const sync = context.providerVipBadge('qq', { loggedIn: true, playbackKeyReady: true, membershipKnown: false }, '', true);
  assert.match(sync, /待同步/);
});
