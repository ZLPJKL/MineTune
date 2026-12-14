'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createConcurrencyLimiter } = require('../security/request-limiter');

function fakeResponse() {
  const res = new EventEmitter();
  res.destroyed = false;
  res.writableEnded = false;
  return res;
}

test('concurrency limiter bounds active work, queues waiting requests, and rejects overflow', async () => {
  const limiter = createConcurrencyLimiter({ maxActive: 1, maxQueue: 2 });
  const first = await limiter.acquire(fakeResponse());
  assert.equal(typeof first, 'function');
  const secondPromise = limiter.acquire(fakeResponse());
  const thirdRes = fakeResponse();
  const thirdPromise = limiter.acquire(thirdRes);
  const overflow = await limiter.acquire(fakeResponse());
  assert.equal(overflow, null);
  assert.deepEqual(limiter.snapshot(), { active: 1, queued: 2, maxActive: 1, maxQueue: 2 });

  first();
  const second = await secondPromise;
  assert.equal(typeof second, 'function');
  thirdRes.emit('close');
  assert.equal(await thirdPromise, null);
  assert.deepEqual(limiter.snapshot(), { active: 1, queued: 0, maxActive: 1, maxQueue: 2 });

  second();
  assert.deepEqual(limiter.snapshot(), { active: 0, queued: 0, maxActive: 1, maxQueue: 2 });
});

test('a destroyed response cannot acquire a slot', async () => {
  const limiter = createConcurrencyLimiter({ maxActive: 1, maxQueue: 1 });
  const res = fakeResponse();
  res.destroyed = true;
  assert.equal(await limiter.acquire(res), null);
  assert.deepEqual(limiter.snapshot(), { active: 0, queued: 0, maxActive: 1, maxQueue: 1 });
});
