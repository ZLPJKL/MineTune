'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isBlockedAddress,
  validateOutboundUrl,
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
    safeFetch('http://93.184.216.34/start', {}, { fetchImpl: privateRedirect }),
    'OUTBOUND_URL_TARGET_PRIVATE',
  );
  assert.deepEqual(calls, ['http://93.184.216.34/start']);

  const downgradeCalls = [];
  const downgrade = async (url) => {
    downgradeCalls.push(url);
    return fakeResponse(302, 'http://93.184.216.34/plain');
  };
  await rejectsWithCode(
    safeFetch('https://93.184.216.34/start', {}, { fetchImpl: downgrade }),
    'OUTBOUND_REDIRECT_DOWNGRADE',
  );
  assert.deepEqual(downgradeCalls, ['https://93.184.216.34/start']);
});
