'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseSenc,
  parseStsc,
  parseStsz,
} = require('../qishui-audio-decryptor/decrypt-utils');

test('MP4 sample tables accept valid entries', () => {
  const fixed = Buffer.alloc(12);
  fixed.writeUInt32BE(16, 4);
  fixed.writeUInt32BE(3, 8);
  assert.deepEqual(parseStsz(fixed), [16, 16, 16]);

  const variable = Buffer.alloc(20);
  variable.writeUInt32BE(0, 4);
  variable.writeUInt32BE(2, 8);
  variable.writeUInt32BE(24, 12);
  variable.writeUInt32BE(40, 16);
  assert.deepEqual(parseStsz(variable), [24, 40]);

  const stsc = Buffer.alloc(20);
  stsc.writeUInt32BE(1, 4);
  stsc.writeUInt32BE(1, 8);
  stsc.writeUInt32BE(4, 12);
  stsc.writeUInt32BE(1, 16);
  assert.deepEqual(parseStsc(stsc), [{ firstChunk: 1, samplesPerChunk: 4, id: 1 }]);

  const senc = Buffer.alloc(16);
  senc.writeUInt32BE(1, 4);
  senc.fill(0xab, 8, 16);
  const ivs = parseSenc(senc);
  assert.equal(ivs.length, 1);
  assert.equal(ivs[0].length, 16);
  assert.deepEqual(ivs[0].subarray(0, 8), Buffer.alloc(8, 0xab));
});

test('MP4 sample table counts are bounded and checked against box length', () => {
  const huge = Buffer.alloc(12);
  huge.writeUInt32BE(0xffffffff, 4);
  huge.writeUInt32BE(0xffffffff, 8);
  assert.throws(() => parseStsz(huge), /safety limit|box length/i);

  const shortTable = Buffer.alloc(16);
  shortTable.writeUInt32BE(0, 4);
  shortTable.writeUInt32BE(10, 8);
  assert.throws(() => parseStsz(shortTable), /box length/i);

  const shortStsc = Buffer.alloc(8);
  shortStsc.writeUInt32BE(1, 4);
  assert.throws(() => parseStsc(shortStsc), /box length/i);

  const hugeStsc = Buffer.alloc(8);
  hugeStsc.writeUInt32BE(0xffffffff, 4);
  assert.throws(() => parseStsc(hugeStsc), /safety limit|box length/i);

  const shortSenc = Buffer.alloc(8);
  shortSenc.writeUInt32BE(1, 4);
  assert.throws(() => parseSenc(shortSenc), /box length/i);

  const hugeSenc = Buffer.alloc(8);
  hugeSenc.writeUInt32BE(0xffffffff, 4);
  assert.throws(() => parseSenc(hugeSenc), /safety limit/i);
});
