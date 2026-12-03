import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTime } from '../src/util.js';

test('time formatting tolerates unavailable metadata', () => {
  assert.equal(formatTime(Infinity), '0:00');
  assert.equal(formatTime(125.9), '2:05');
});
