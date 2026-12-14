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

test('a mid-stream sample-rate change is rejected instead of corrupting beat timing', () => {
  assert.equal(analyzer.nextAnalysisSampleRate(0, 44100), 44100);
  assert.equal(analyzer.nextAnalysisSampleRate(44100, 44100), 44100);
  assert.equal(analyzer.nextAnalysisSampleRate(44100, 0), 44100);
  assert.throws(
    () => analyzer.nextAnalysisSampleRate(44100, 48000),
    (error) => error && error.code === 'DJ_ANALYSIS_SAMPLE_RATE_CHANGED',
  );
});
