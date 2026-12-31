'use strict';

// QQ Music's playback ticket (qm_keyst / qqmusic_key) is short-lived (about
// three days). The refresh token returned by the official web login can issue
// a new one before it expires. These helpers only build and validate that
// exchange; the caller owns network I/O and encrypted credential persistence.

// Keep one fixed endpoint. Replaying the same refresh token against several
// hosts after an error multiplies the chance of triggering QQ risk controls
// without making the credential any more valid.
const QQ_REFRESH_URLS = [
  'https://u.y.qq.com/cgi-bin/musicu.fcg',
];
const QQ_REFRESH_HEADERS = {
  'Content-Type': 'application/json;charset=UTF-8',
  'User-Agent': 'QQMusic 14090008(android 15)',
  Referer: 'https://y.qq.com/',
};
const QQ_REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;

function cleanValue(value) {
  return String(value == null ? '' : value).replace(/\0/g, '').trim();
}

function parseQQCookieHeader(cookieText) {
  const out = {};
  String(cookieText || '').split(';').forEach((part) => {
    const raw = String(part || '').trim();
    if (!raw) return;
    const index = raw.indexOf('=');
    if (index <= 0) return;
    const key = raw.slice(0, index).trim();
    const value = raw.slice(index + 1).trim();
    if (key) out[key] = value;
  });
  return out;
}

function serializeQQCookieHeader(obj) {
  return Object.keys(obj || {})
    .filter((key) => obj[key] != null && String(obj[key]) !== '')
    .map((key) => key + '=' + String(obj[key]))
    .join('; ');
}

function normalizeDigits(value) {
  const digits = cleanValue(value).replace(/\D/g, '');
  return digits.replace(/^0+/, '') || digits;
}

function qqCookieIdentity(obj) {
  obj = obj || {};
  const playbackKey = cleanValue(obj.qm_keyst || obj.qqmusic_key || obj.music_key || obj.wxskey);
  const isWechat = !!obj.wxopenid
    || Number(obj.login_type) === 2
    || Number(obj.tmeLoginType) === 1
    || /^W_X/i.test(playbackKey);
  const rawUin = isWechat
    ? (obj.wxuin || obj.uin || obj.p_uin || '')
    : (obj.uin || obj.qqmusic_uin || obj.wxuin || obj.p_uin || '');
  return { isWechat, uin: normalizeDigits(rawUin), playbackKey };
}

function qqRefreshToken(obj, isWechat) {
  obj = obj || {};
  return cleanValue(isWechat
    ? (obj.wxrefresh_token || obj.psrf_qqrefresh_token)
    : (obj.psrf_qqrefresh_token || obj.wxrefresh_token));
}

function qqTicketCreatedAtMs(obj) {
  const raw = Number(cleanValue(obj && obj.psrf_musickey_createtime));
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return raw > 1e12 ? raw : raw * 1000;
}

function qqCredentialNeedsRefresh(cookieText, now, options) {
  options = options || {};
  const nowMs = Number(now) || Date.now();
  const obj = parseQQCookieHeader(cookieText);
  const identity = qqCookieIdentity(obj);
  if (!identity.uin || !identity.playbackKey) return false;
  if (!qqRefreshToken(obj, identity.isWechat)) return false;
  const createdAt = qqTicketCreatedAtMs(obj);
  // Without a signed creation time there is no safe way to tell whether a
  // freshly imported cookie is about to expire. Do not immediately exchange a
  // manual login through the mobile refresh endpoint just because a timestamp
  // is missing; a later official login will write the timestamp again.
  if (!createdAt) return false;
  if (createdAt > nowMs + 5 * 60 * 1000) return false;
  const refreshAfter = Math.max(60 * 1000, Number(options.refreshAfterMs) || QQ_REFRESH_AFTER_MS);
  return nowMs - createdAt >= refreshAfter;
}

function existingQQCredentialIsNewer(candidateCookie, existingCookie) {
  const candidateObj = parseQQCookieHeader(candidateCookie);
  const existingObj = parseQQCookieHeader(existingCookie);
  const candidateIdentity = qqCookieIdentity(candidateObj);
  const existingIdentity = qqCookieIdentity(existingObj);
  if (!existingIdentity.uin || existingIdentity.uin !== candidateIdentity.uin) return false;
  const candidateAt = qqTicketCreatedAtMs(candidateObj);
  const existingAt = qqTicketCreatedAtMs(existingObj);
  return existingAt > 0 && candidateAt > 0 && existingAt > candidateAt;
}

function buildQQCredentialRefreshRequest(cookieText) {
  const obj = parseQQCookieHeader(cookieText);
  const identity = qqCookieIdentity(obj);
  if (!identity.uin || !identity.playbackKey) return null;
  const refreshToken = qqRefreshToken(obj, identity.isWechat);
  if (!refreshToken) return null;
  const loginType = identity.isWechat ? 1 : 2;
  const comm = {
    ct: 11,
    cv: 14090008,
    v: 14090008,
    chid: '10003505',
    os_ver: '15',
    phonetype: '24122RKC7C',
    tmeAppID: 'qqmusic',
    nettype: 'NETWORK_WIFI',
    udid: '0',
    OpenUDID: '0',
    QIMEI36: '0',
    uin: identity.uin,
    qq: identity.uin,
    authst: identity.playbackKey,
    tmeLoginType: loginType,
  };
  let param;
  if (identity.isWechat) {
    param = {
      openid: cleanValue(obj.wxopenid || obj.psrf_qqopenid),
      refresh_token: refreshToken,
      str_musicid: cleanValue(obj.qm_str_musicid || obj.wxuin || identity.uin),
      musickey: identity.playbackKey,
      unionid: cleanValue(obj.psrf_qqunionid || obj.wxunionid),
      refresh_key: cleanValue(obj.qm_refresh_key),
      loginMode: 2,
    };
  } else {
    const numericMusicId = /^\d+$/.test(identity.uin) && Number.isSafeInteger(Number(identity.uin))
      ? Number(identity.uin)
      : 0;
    param = {
      openid: cleanValue(obj.psrf_qqopenid || obj.wxopenid),
      access_token: cleanValue(obj.psrf_qqaccess_token),
      refresh_token: refreshToken,
      expired_in: Number(obj.psrf_access_token_expiresAt) || 0,
      musicid: numericMusicId,
      musickey: identity.playbackKey,
      refresh_key: cleanValue(obj.qm_refresh_key),
      loginMode: 2,
    };
  }
  const bodyText = JSON.stringify({
    comm,
    request: {
      module: 'music.login.LoginServer',
      method: 'Login',
      param,
    },
  });
  return {
    urls: QQ_REFRESH_URLS.slice(),
    headers: Object.assign({}, QQ_REFRESH_HEADERS, {
      Cookie: String(cookieText || '').trim(),
      'Content-Length': String(Buffer.byteLength(bodyText)),
    }),
    body: bodyText,
    uin: identity.uin,
    isWechat: identity.isWechat,
  };
}

function applyQQCredentialRefreshResponse(cookieText, response, now) {
  const obj = parseQQCookieHeader(cookieText);
  const identity = qqCookieIdentity(obj);
  if (!identity.uin) return { ok: false, error: 'QQ_REFRESH_IDENTITY_MISSING' };
  if (!response || typeof response !== 'object') return { ok: false, error: 'QQ_REFRESH_RESPONSE_INVALID' };
  const rootCode = Number(response.code);
  if (!Number.isFinite(rootCode) || rootCode !== 0) {
    return { ok: false, error: 'QQ_REFRESH_REJECTED', code: Number.isFinite(rootCode) ? rootCode : 0 };
  }
  const inner = response.request
    || response['music.login.LoginServer.Login']
    || response.req1
    || null;
  const innerCode = Number(inner && inner.code);
  if (!inner || !Number.isFinite(innerCode) || innerCode !== 0) {
    return { ok: false, error: 'QQ_REFRESH_REJECTED', code: Number.isFinite(innerCode) ? innerCode : 0 };
  }
  const data = inner.data && typeof inner.data === 'object' ? inner.data : null;
  const musicKey = cleanValue(data && data.musickey);
  if (!data || !musicKey) return { ok: false, error: 'QQ_REFRESH_NO_MUSICKEY' };
  const returnedUin = normalizeDigits(data.str_musicid || data.musicid || data.uin || '');
  if (!returnedUin) return { ok: false, error: 'QQ_REFRESH_ACCOUNT_UNVERIFIED' };
  if (returnedUin !== identity.uin) return { ok: false, error: 'QQ_REFRESH_ACCOUNT_MISMATCH' };

  const nowMs = Number(now) || Date.now();
  const next = Object.assign({}, obj, {
    qm_keyst: musicKey,
    qqmusic_key: musicKey,
    psrf_musickey_createtime: String(
      Number(data.musickeyCreateTime) > 0
        ? Number(data.musickeyCreateTime)
        : Math.floor(nowMs / 1000)
    ),
  });
  if (data.loginType != null && Number(data.loginType) > 0) {
    next.tmeLoginType = String(Number(data.loginType));
  }
  if (returnedUin) {
    next.qm_str_musicid = returnedUin;
    if (identity.isWechat) next.wxuin = returnedUin;
    else next.uin = returnedUin;
  }
  if (!identity.isWechat && !next.login_type) next.login_type = '1';
  if (identity.isWechat && !next.login_type) next.login_type = '2';
  if (cleanValue(data.encryptUin)) next.euin = cleanValue(data.encryptUin);
  if (cleanValue(data.openid)) {
    next[identity.isWechat ? 'wxopenid' : 'psrf_qqopenid'] = cleanValue(data.openid);
  }
  if (cleanValue(data.unionid)) {
    next.psrf_qqunionid = cleanValue(data.unionid);
    if (identity.isWechat) next.wxunionid = cleanValue(data.unionid);
  }
  if (cleanValue(data.refresh_token)) {
    next[identity.isWechat ? 'wxrefresh_token' : 'psrf_qqrefresh_token'] = cleanValue(data.refresh_token);
  }
  if (cleanValue(data.access_token)) next.psrf_qqaccess_token = cleanValue(data.access_token);
  if (data.expired_at != null && Number(data.expired_at) > 0) {
    next.psrf_access_token_expiresAt = String(Number(data.expired_at));
  }
  if (cleanValue(data.refresh_key)) next.qm_refresh_key = cleanValue(data.refresh_key);
  return {
    ok: true,
    cookie: serializeQQCookieHeader(next),
    uin: identity.uin,
    refreshedAt: nowMs,
  };
}

module.exports = {
  QQ_REFRESH_AFTER_MS,
  QQ_REFRESH_HEADERS,
  QQ_REFRESH_URLS,
  applyQQCredentialRefreshResponse,
  buildQQCredentialRefreshRequest,
  existingQQCredentialIsNewer,
  parseQQCookieHeader,
  qqCredentialNeedsRefresh,
  qqTicketCreatedAtMs,
  serializeQQCookieHeader,
  _test: {
    normalizeDigits,
    qqCookieIdentity,
    qqRefreshToken,
    qqTicketCreatedAtMs,
  },
};
