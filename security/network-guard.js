'use strict';

const dns = require('dns');
const net = require('net');
let undici = null;
try { undici = require('undici'); } catch (_) { }
const CAN_PIN_OUTBOUND_FETCH = !!(undici && typeof undici.Agent === 'function' && typeof undici.fetch === 'function');

// Addresses that must never be reachable through the app's server-side media
// proxies. This blocks loopback, private networks, link-local/cloud metadata,
// carrier-grade NAT, multicast and documentation ranges.
const blocked = new net.BlockList();
[
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
].forEach(([address, prefix]) => blocked.addSubnet(address, prefix, 'ipv4'));
[
  ['::', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
].forEach(([address, prefix]) => blocked.addSubnet(address, prefix, 'ipv6'));

// TUN proxy clients in fake-IP mode resolve every public hostname to the
// RFC 2544 benchmark range. Only official provider media CDN hostnames may
// opt into that range; arbitrary hosts, loopback and all other private ranges
// stay blocked.
const PROVIDER_MEDIA_CDN_SUFFIXES = [
  // NetEase Cloud Music audio and cover CDN.
  'music.126.net',
  // QQ Music audio, cover and image CDN.
  'qqmusic.qq.com',
  'qqmusic.tc.qq.com',
  'y.qq.com',
  'y.gtimg.cn',
  'qpic.cn',
  // Qishui Music / Douyin / ByteDance media and static CDN.
  'qishui.com',
  'cdn-qishui.com',
  'douyinvod.com',
  'douyinpic.com',
  'douyin.com',
  'ixigua.com',
  'douyinstatic.com',
  'byteimg.com',
  'bytecdn.cn',
  'bytecdntp.com',
  'bytednsdoc.com',
  'bytetos.com',
  'bytedance.com',
  'byted.org',
  'bytegoofy.com',
  'byteacctimg.com',
  'ibytedtos.com',
  'pstatp.com',
  'iesdouyin.com',
  'snssdk.com',
  'amemv.com',
  'volccdn.com',
  'zjcdn.com',
  'ttwstatic.com',
  'zijieapi.com',
  'yhgfb-cn-static.com',
  // Other supported music providers.
  'kugou.com',
  'spotify.com',
  'spotifycdn.com',
  'scdn.co',
  'audio-ak-spotify-com.akamaized.net',
];

function outboundError(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function stripHostname(hostname) {
  return String(hostname || '').replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
}

function isBlockedAddress(address) {
  const family = net.isIP(String(address || ''));
  if (family === 4) return blocked.check(String(address), 'ipv4');
  if (family === 6) return blocked.check(String(address), 'ipv6');
  return true;
}

function isFakeProxyIpv4(address) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(address || ''));
  if (!match) return false;
  const octets = match.slice(1).map((part) => Number(part));
  return octets.every((part) => part >= 0 && part <= 255)
    && octets[0] === 198
    && (octets[1] === 18 || octets[1] === 19);
}

function isProviderMediaCdnHostname(hostname) {
  const host = stripHostname(hostname);
  if (!host) return false;
  return PROVIDER_MEDIA_CDN_SUFFIXES.some((suffix) => host === suffix || host.endsWith('.' + suffix));
}

async function lookupAddresses(hostname, lookupImpl) {
  if (net.isIP(hostname)) return [hostname];
  const lookup = lookupImpl || dns.promises.lookup;
  const rows = await lookup(hostname, { all: true, verbatim: true });
  return (Array.isArray(rows) ? rows : [rows])
    .map((row) => (typeof row === 'string' ? row : row && row.address))
    .filter(Boolean);
}

async function resolveValidatedOutboundUrl(value, options = {}) {
  let url;
  try {
    url = value instanceof URL ? new URL(value.href) : new URL(String(value || ''));
  } catch (_) {
    throw outboundError('OUTBOUND_URL_INVALID');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw outboundError('OUTBOUND_URL_PROTOCOL_NOT_ALLOWED');
  }
  if (options.httpsOnly === true && url.protocol !== 'https:') {
    throw outboundError('OUTBOUND_URL_HTTPS_REQUIRED');
  }
  if (url.username || url.password) {
    throw outboundError('OUTBOUND_URL_CREDENTIALS_NOT_ALLOWED');
  }
  const hostname = stripHostname(url.hostname);
  if (!hostname) throw outboundError('OUTBOUND_URL_HOST_INVALID');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    throw outboundError('OUTBOUND_URL_TARGET_PRIVATE');
  }
  let addresses = [];
  try {
    addresses = await lookupAddresses(hostname, options.lookup);
  } catch (_) {
    throw outboundError('OUTBOUND_URL_HOST_UNRESOLVED');
  }
  if (!addresses.length) throw outboundError('OUTBOUND_URL_HOST_UNRESOLVED');
  const providerMediaHost = isProviderMediaCdnHostname(hostname);
  for (const address of addresses) {
    if (isBlockedAddress(address) && !(providerMediaHost && isFakeProxyIpv4(address))) {
      throw outboundError('OUTBOUND_URL_TARGET_PRIVATE');
    }
  }
  return { url, addresses: addresses.slice() };
}

async function validateOutboundUrl(value, options = {}) {
  return (await resolveValidatedOutboundUrl(value, options)).url;
}

function createPinnedDispatcher(hostname, addresses) {
  if (!undici || typeof undici.Agent !== 'function' || !Array.isArray(addresses) || !addresses.length) return null;
  const expectedHost = stripHostname(hostname);
  const pinned = addresses
    .map((address) => ({ address: String(address || ''), family: net.isIP(String(address || '')) }))
    .filter((entry) => entry.address && entry.family);
  if (!pinned.length) return null;
  return new undici.Agent({
    connect: {
      lookup(name, options, callback) {
        if (stripHostname(name) !== expectedHost) {
          const error = outboundError('OUTBOUND_PINNED_HOST_MISMATCH');
          callback(error);
          return;
        }
        if (options && options.all) callback(null, pinned);
        else callback(null, pinned[0].address, pinned[0].family);
      },
    },
  });
}

const pinnedDispatcherPool = new Map();
const MAX_PINNED_DISPATCHERS = 16;
function getPinnedDispatcher(hostname, addresses) {
  if (!Array.isArray(addresses) || !addresses.length) return null;
  const normalizedHost = stripHostname(hostname);
  const addressKey = addresses.map((address) => String(address || '')).sort().join(',');
  const key = normalizedHost + '|' + addressKey;
  let entry = pinnedDispatcherPool.get(key);
  if (!entry) {
    const agent = createPinnedDispatcher(hostname, addresses);
    if (!agent) return null;
    entry = { agent };
    pinnedDispatcherPool.set(key, entry);
  } else {
    pinnedDispatcherPool.delete(key);
    pinnedDispatcherPool.set(key, entry);
  }
  while (pinnedDispatcherPool.size > MAX_PINNED_DISPATCHERS) {
    const oldestKey = pinnedDispatcherPool.keys().next().value;
    const oldest = pinnedDispatcherPool.get(oldestKey);
    pinnedDispatcherPool.delete(oldestKey);
    if (oldest && oldest.agent) oldest.agent.close().catch(() => {});
  }
  return entry.agent;
}

function redirectMayChangeMethod(status) {
  return status === 301 || status === 302 || status === 303;
}

async function safeFetch(input, init = {}, options = {}) {
  const maxRedirects = Math.max(0, Math.min(10, Number(options.maxRedirects) || 5));
  const testFetchImpl = typeof options.testFetchImpl === 'function' ? options.testFetchImpl : null;
  if (testFetchImpl && options.allowUnpinnedFetch !== true) {
    throw outboundError('OUTBOUND_DNS_PINNING_REQUIRED');
  }
  if (!testFetchImpl && !CAN_PIN_OUTBOUND_FETCH) {
    throw outboundError('OUTBOUND_DNS_PINNING_UNAVAILABLE');
  }
  const usePinnedFetch = !testFetchImpl;
  const fetchImpl = testFetchImpl || (undici && undici.fetch);
  let resolved = await resolveValidatedOutboundUrl(input, { lookup: options.lookup, httpsOnly: options.httpsOnly });
  let url = resolved.url;
  let addresses = resolved.addresses;
  let requestInit = Object.assign({}, init, { redirect: 'manual' });
  const method = String(requestInit.method || 'GET').toUpperCase();
  for (let redirects = 0; ; redirects += 1) {
    const dispatcher = usePinnedFetch ? getPinnedDispatcher(url.hostname, addresses) : null;
    if (usePinnedFetch && !dispatcher) throw outboundError('OUTBOUND_DNS_PINNING_UNAVAILABLE');
    const response = await fetchImpl(url.href, dispatcher
      ? Object.assign({}, requestInit, { dispatcher })
      : requestInit);
    const status = Number(response.status) || 0;
    const isRedirect = status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
    if (!isRedirect) return response;
    const location = response.headers && response.headers.get ? response.headers.get('location') : '';
    try {
      if (response.body && typeof response.body.cancel === 'function') await response.body.cancel();
    } catch (_) { }
    if (!location) return response;
    if (redirects >= maxRedirects) throw outboundError('OUTBOUND_REDIRECT_LIMIT');
    let next;
    try {
      next = new URL(location, url.href);
    } catch (_) {
      throw outboundError('OUTBOUND_REDIRECT_INVALID');
    }
    if (url.protocol === 'https:' && next.protocol === 'http:') {
      throw outboundError('OUTBOUND_REDIRECT_DOWNGRADE');
    }
    if (redirectMayChangeMethod(status) && method !== 'GET' && method !== 'HEAD') {
      // The app's server-side fetches are GET/HEAD. Refuse to blindly replay a
      // request body to a new origin on a method-changing redirect.
      throw outboundError('OUTBOUND_REDIRECT_METHOD_UNSUPPORTED');
    }
    const nextResolved = await resolveValidatedOutboundUrl(next, { lookup: options.lookup, httpsOnly: options.httpsOnly });
    if (url.protocol === 'https:' && nextResolved.url.protocol === 'http:') {
      throw outboundError('OUTBOUND_REDIRECT_DOWNGRADE');
    }
    url = nextResolved.url;
    addresses = nextResolved.addresses;
    requestInit = Object.assign({}, requestInit, { redirect: 'manual' });
  }
}

module.exports = {
  isBlockedAddress,
  isFakeProxyIpv4,
  isProviderMediaCdnHostname,
  validateOutboundUrl,
  createPinnedDispatcher,
  safeFetch,
  outboundError,
};
