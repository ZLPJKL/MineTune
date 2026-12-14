'use strict';

const dns = require('dns');
const net = require('net');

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

async function lookupAddresses(hostname, lookupImpl) {
  if (net.isIP(hostname)) return [hostname];
  const lookup = lookupImpl || dns.promises.lookup;
  const rows = await lookup(hostname, { all: true, verbatim: true });
  return (Array.isArray(rows) ? rows : [rows])
    .map((row) => (typeof row === 'string' ? row : row && row.address))
    .filter(Boolean);
}

async function validateOutboundUrl(value, options = {}) {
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
  for (const address of addresses) {
    if (isBlockedAddress(address)) {
      throw outboundError('OUTBOUND_URL_TARGET_PRIVATE');
    }
  }
  return url;
}

function redirectMayChangeMethod(status) {
  return status === 301 || status === 302 || status === 303;
}

async function safeFetch(input, init = {}, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const maxRedirects = Math.max(0, Math.min(10, Number(options.maxRedirects) || 5));
  let url = await validateOutboundUrl(input, { lookup: options.lookup, httpsOnly: options.httpsOnly });
  let requestInit = Object.assign({}, init, { redirect: 'manual' });
  const method = String(requestInit.method || 'GET').toUpperCase();
  for (let redirects = 0; ; redirects += 1) {
    const response = await fetchImpl(url.href, requestInit);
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
    const validated = await validateOutboundUrl(next, { lookup: options.lookup, httpsOnly: options.httpsOnly });
    if (url.protocol === 'https:' && validated.protocol === 'http:') {
      throw outboundError('OUTBOUND_REDIRECT_DOWNGRADE');
    }
    url = validated;
    requestInit = Object.assign({}, requestInit, { redirect: 'manual' });
  }
}

module.exports = {
  isBlockedAddress,
  validateOutboundUrl,
  safeFetch,
  outboundError,
};
