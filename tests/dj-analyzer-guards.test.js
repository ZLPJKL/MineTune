'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const analyzer = require('../dj-analyzer');

test('podcast DJ analysis rejects invalid or overlong URLs before any network access', async () => {
  await assert.rejects(
    analyzer.analyzePodcastDjStream('not-a-url', {}),
    /Invalid audio url/,
  );
  await assert.rejects(
    analyzer.analyzePodcastDjStream('https://example.invalid/audio.mp3', {
      durationSec: analyzer.MAX_ANALYSIS_DURATION_SEC + 1,
    }),
    /Audio exceeds analysis duration limit/,
  );
  await assert.rejects(
    analyzer.analyzePodcastDjIntro('https://example.invalid/audio.mp3', {
      durationSec: analyzer.MAX_ANALYSIS_DURATION_SEC + 1,
    }),
    /Audio exceeds analysis duration limit/,
  );
});

test('empty low-energy tracks produce an explicit empty map', () => {
  const map = analyzer.buildBeatMapFromLowEnergy([], [], 0.01, 0);
  assert.equal(map.visualBeatCount, 0);
  assert.deepEqual(map.kicks, []);
  assert.deepEqual(map.cameraBeats, []);
});
