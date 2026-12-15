'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { fetch: undiciFetch } = require('undici');
const {
  isBlockedAddress,
  isFakeProxyIpv4,
  isProviderMediaCdnHostname,
  validateOutboundUrl,
  createPinnedDispatcher,
  safeFetch,
} = require('../security/network-guard');

async function rejectsWithCode(promise, code) {
  await assert.rejects(promise, (error) => error && error.code === code);
}

test('private, loopback, link-local and mapped IPv6 targets are blocked', async () => {
  const blocked = [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.1.1',
    '192.168.1.1',
    '169.254.1.1',
    '::1',
    'fe80::1',
    'fc00::1',
    '::ffff:127.0.0.1',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
  ];
  for (const address of blocked) {
    assert.equal(isBlockedAddress(address), true, 'must block ' + address);
    const host = address.includes(':') ? '[' + address + ']' : address;
    await rejectsWithCode(
      validateOutboundUrl('http://' + host + '/media'),
      'OUTBOUND_URL_TARGET_PRIVATE',
    );
  }
});

test('public IPv4 and IPv6 addresses remain reachable', async () => {
  assert.equal(isBlockedAddress('93.184.216.34'), false);
  assert.equal(isBlockedAddress('2606:4700:4700::1111'), false);
  assert.equal((await validateOutboundUrl('https://93.184.216.34/media')).hostname, '93.184.216.34');
  assert.equal((await validateOutboundUrl('https://[2606:4700:4700::1111]/media')).hostname, '[2606:4700:4700::1111]');
});

test('only http(s) without embedded credentials is allowed', async () => {
  await rejectsWithCode(validateOutboundUrl('file:///etc/passwd'), 'OUTBOUND_URL_PROTOCOL_NOT_ALLOWED');
  await rejectsWithCode(validateOutboundUrl('ftp://93.184.216.34/media'), 'OUTBOUND_URL_PROTOCOL_NOT_ALLOWED');
  await rejectsWithCode(
    validateOutboundUrl('https://user:password@93.184.216.34/media'),
    'OUTBOUND_URL_CREDENTIALS_NOT_ALLOWED',
  );
});

test('DNS answers are checked for every resolved address', async () => {
  await rejectsWithCode(
    validateOutboundUrl('https://media.example/audio', {
      lookup: async () => [{ address: '203.0.113.10', family: 4 }],
    }),
    'OUTBOUND_URL_TARGET_PRIVATE',
  );
  await rejectsWithCode(
    validateOutboundUrl('https://media.example/audio', {
      lookup: async () => [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.7', family: 4 }],
    }),
    'OUTBOUND_URL_TARGET_PRIVATE',
  );
  await rejectsWithCode(
    validateOutboundUrl('https://media.example/audio', { lookup: async () => [] }),
    'OUTBOUND_URL_HOST_UNRESOLVED',
  );
});

test('official provider CDN hosts may use TUN fake-IP answers while other hosts stay blocked', async () => {
  assert.equal(isBlockedAddress('198.18.0.219'), true, 'the generic blocklist must still include the fake-IP range');
  assert.equal(isFakeProxyIpv4('198.18.0.219'), true);
  assert.equal(isFakeProxyIpv4('198.19.255.254'), true);
  assert.equal(isFakeProxyIpv4('198.20.0.1'), false);
  assert.equal(isFakeProxyIpv4('198.17.255.254'), false);
  assert.equal(isFakeProxyIpv4('127.0.0.1'), false);
  assert.equal(isProviderMediaCdnHostname('m7.music.126.net'), true);
  assert.equal(isProviderMediaCdnHostname('ws.stream.qqmusic.qq.com'), true);
  assert.equal(isProviderMediaCdnHostname('aqqmusic.tc.qq.com'), true);
  assert.equal(isProviderMediaCdnHostname('y.qq.com'), true);
  assert.equal(isProviderMediaCdnHostname('y.gtimg.cn'), true);
  assert.equal(isProviderMediaCdnHostname('thirdqq.qlogo.cn'), true);
  assert.equal(isProviderMediaCdnHostname('q1.qlogo.cn'), true);
  assert.equal(isProviderMediaCdnHostname('v26-web.douyinvod.com'), true);
  assert.equal(isProviderMediaCdnHostname('p3.douyinpic.com'), true);
  assert.equal(isProviderMediaCdnHostname('p1.byteimg.com'), true);
  assert.equal(isProviderMediaCdnHostname('music.126.net.evil.example'), false);
  assert.equal(isProviderMediaCdnHostname('notmusic.126.net'), false);
  assert.equal(isProviderMediaCdnHostname('2937web.cdn-qishui.com'), false);
  assert.equal(isProviderMediaCdnHostname('cdn-qishui.com'), false);
  assert.equal(isProviderMediaCdnHostname('www.ixigua.com'), false);
  assert.equal(isProviderMediaCdnHostname('fs.w.kugou.com'), false);
  assert.equal(isProviderMediaCdnHostname('audio-cf.spotifycdn.com'), false);
  assert.equal(isProviderMediaCdnHostname('qpic.cn'), false);
  assert.equal(isProviderMediaCdnHostname('music.tc.qq.com'), false);
  assert.equal(isProviderMediaCdnHostname('qlogo.cn.evil.example'), false);

  const fakeLookup = async () => [{ address: '198.18.0.219', family: 4 }];
  for (const url of [
    'https://m7.music.126.net/media.mp3',
    'https://ws.stream.qqmusic.qq.com/media.flac',
    'https://aqqmusic.tc.qq.com/media.m4a',
    'https://y.qq.com/music/photo_new/cover.jpg',
    'https://y.gtimg.cn/music/photo_new/cover.jpg',
    'https://thirdqq.qlogo.cn/g?b=qq&nk=10000&s=100',
    'https://q1.qlogo.cn/g?b=qq&nk=10000&s=100',
    'https://v26-web.douyinvod.com/media.m4a',
    'https://p3.douyinpic.com/media.jpg',
    'https://p1.byteimg.com/media.jpg',
  ]) {
    assert.equal((await validateOutboundUrl(url, { lookup: fakeLookup })).hostname, new URL(url).hostname);
  }
  for (const url of [
    'https://2937web.cdn-qishui.com/asset.js',
    'https://cdn-qishui.com/asset.js',
    'https://www.ixigua.com/media.mp4',
    'https://fs.w.kugou.com/media.mp3',
    'https://audio-cf.spotifycdn.com/media.mp3',
    'https://qpic.cn/media.jpg',
    'https://music.tc.qq.com/media.mp3',
  ]) {
    await rejectsWithCode(
      validateOutboundUrl(url, { lookup: fakeLookup }),
      'OUTBOUND_URL_TARGET_PRIVATE',
      'removed or unnecessary domain must not inherit the fake-IP allowance: ' + url,
    );
  }
  await rejectsWithCode(
    validateOutboundUrl('https://media.example/audio.mp3', { lookup: fakeLookup }),
    'OUTBOUND_URL_TARGET_PRIVATE',
  );
  await rejectsWithCode(
    validateOutboundUrl('https://m7.music.126.net.evil.example/audio.mp3', { lookup: fakeLookup }),
    'OUTBOUND_URL_TARGET_PRIVATE',
  );
  await rejectsWithCode(
    validateOutboundUrl('https://notmusic.126.net/audio.mp3', { lookup: fakeLookup }),
    'OUTBOUND_URL_TARGET_PRIVATE',
  );
  await rejectsWithCode(
    validateOutboundUrl('https://198.18.0.219/audio.mp3'),
    'OUTBOUND_URL_TARGET_PRIVATE',
    'an IP literal in the fake-IP range must never count as an allowed CDN host',
  );
  await rejectsWithCode(
    validateOutboundUrl('https://m7.music.126.net/audio.mp3', {
      lookup: async () => [{ address: '198.18.0.219', family: 4 }, { address: '10.0.0.7', family: 4 }],
    }),
    'OUTBOUND_URL_TARGET_PRIVATE',
  );
  await rejectsWithCode(
    validateOutboundUrl('https://m7.music.126.net/audio.mp3', {
      lookup: async () => [{ address: '127.0.0.1', family: 4 }],
    }),
    'OUTBOUND_URL_TARGET_PRIVATE',
  );
});

test('safeFetch accepts fake-IP answers only for an official provider media CDN hostname', async () => {
  let requested = '';
  const fakeLookup = async () => [{ address: '198.18.0.219', family: 4 }];
  const response = await safeFetch('https://m7.music.126.net/track.mp3', {}, {
    lookup: fakeLookup,
    testFetchImpl: async (url) => {
      requested = url;
      return new Response('probe', { status: 206 });
    },
    allowUnpinnedFetch: true,
  });
  assert.equal(response.status, 206);
  assert.equal(requested, 'https://m7.music.126.net/track.mp3');
  await rejectsWithCode(
    safeFetch('https://media.example/track.mp3', {}, {
      lookup: fakeLookup,
      testFetchImpl: async () => new Response('unexpected', { status: 200 }),
      allowUnpinnedFetch: true,
    }),
    'OUTBOUND_URL_TARGET_PRIVATE',
  );
});

test('safeFetch revalidates redirects and refuses https downgrade', async () => {
  function fakeResponse(status, location) {
    return {
      status,
      headers: {
        get(name) {
          return String(name).toLowerCase() === 'location' ? location : '';
        },
      },
      body: { cancel: async () => {} },
    };
  }

  const calls = [];
  const privateRedirect = async (url) => {
    calls.push(url);
    return fakeResponse(302, 'http://127.0.0.1/private');
  };
  await rejectsWithCode(
    safeFetch('http://93.184.216.34/start', {}, { testFetchImpl: privateRedirect, allowUnpinnedFetch: true }),
    'OUTBOUND_URL_TARGET_PRIVATE',
  );
  assert.deepEqual(calls, ['http://93.184.216.34/start']);

  const downgradeCalls = [];
  const downgrade = async (url) => {
    downgradeCalls.push(url);
    return fakeResponse(302, 'http://93.184.216.34/plain');
  };
  await rejectsWithCode(
    safeFetch('https://93.184.216.34/start', {}, { testFetchImpl: downgrade, allowUnpinnedFetch: true }),
    'OUTBOUND_REDIRECT_DOWNGRADE',
  );
  assert.deepEqual(downgradeCalls, ['https://93.184.216.34/start']);
});

test('safeFetch requires an explicit test-only opt-in before bypassing DNS pinning', async () => {
  let called = false;
  await rejectsWithCode(
    safeFetch('http://93.184.216.34/start', {}, {
      testFetchImpl: async () => {
        called = true;
        return new Response('unexpected');
      },
    }),
    'OUTBOUND_DNS_PINNING_REQUIRED',
  );
  assert.equal(called, false);
});

test('pinned dispatcher connects only to the pre-validated addresses', async () => {
  const server = http.createServer((req, res) => res.end('host=' + req.headers.host));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const dispatcher = createPinnedDispatcher('pin-test.invalid', ['127.0.0.1']);
  assert.ok(dispatcher, 'a pinned undici dispatcher must be available');
  try {
    const response = await undiciFetch(`http://pin-test.invalid:${port}/media`, { dispatcher });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), `host=pin-test.invalid:${port}`);
  } finally {
    await dispatcher.close().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
  }
});
