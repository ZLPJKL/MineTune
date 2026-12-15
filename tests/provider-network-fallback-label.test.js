'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('probe-only network failures are labeled as network problems instead of copyright restrictions', () => {
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const fallback = fs.readFileSync(path.join(root, 'public/js/modules/05-playback/11-provider-fallback.js'), 'utf8');
  assert.match(server, /function probeFailuresOnlyNetwork\(probeFailures\)/);
  assert.match(server, /probeFailuresOnlyNetwork\(probeFailures\)\s*\n\s*\? playbackRestriction\('netease', 'network_unavailable'/);
  assert.match(server, /probeFailuresOnlyNetwork\(probeFailures\)\s*\n\s*\? playbackRestriction\('qq', 'network_unavailable'/);
  assert.match(server, /every\(\(failure\) => \/:\(\?:network\|timeout\)\$\/i\.test/);
  assert.match(fallback, /category === 'network_unavailable'/);
  assert.match(fallback, /title: '音频连接失败'/);
});
