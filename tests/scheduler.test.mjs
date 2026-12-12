import test from 'node:test';
import assert from 'node:assert/strict';
import { beatTimes } from '../app/js/audio/scheduler.js';

test('beatTimes at 60 bpm', () => {
  assert.deepEqual(beatTimes(10, 60, [0, 1, 2.5]), [10, 11, 12.5]);
});
test('beatTimes at 120 bpm', () => {
  assert.deepEqual(beatTimes(0, 120, [4]), [2]);
});
