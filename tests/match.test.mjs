import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchOpenString, judgeExpected } from '../app/js/core/match.js';

test('открытые струны', () => {
  assert.equal(matchOpenString(82.41).string, 6);
  assert.equal(matchOpenString(329.63).string, 1);
  assert.equal(matchOpenString(110).string, 5);
});
test('между струнами → null', () => assert.equal(matchOpenString(100), null));
test('другая октава струны → null', () => assert.equal(matchOpenString(659.26), null));
test('judgeExpected: точная нота', () => assert.equal(judgeExpected(329.63, [64]).ok, true));
test('judgeExpected: октава без allowOctave', () => assert.equal(judgeExpected(659.26, [64]).ok, false));
test('judgeExpected: октава с allowOctave', () => assert.equal(judgeExpected(659.26, [64], { allowOctave: true }).ok, true));
test('judgeExpected: ближайшая из нескольких', () => assert.equal(judgeExpected(196, [55, 64]).nearestMidi, 55));
test('judgeExpected: сдвиг в центах', () => {
  const r = judgeExpected(329.63 * Math.pow(2, 30 / 1200), [64]);
  assert.ok(Math.abs(r.cents - 30) < 0.5);
  assert.equal(r.ok, true);
  assert.equal(judgeExpected(329.63 * Math.pow(2, 100 / 1200), [64]).ok, false);
});

test('kidPlayed: басовая нота, услышанная на октаву выше, засчитывается; высокая — нет', async () => {
  const { kidPlayed } = await import('../app/js/core/match.js');
  assert.equal(kidPlayed(82.41, [40]), true); // ми шестой струны
  assert.equal(kidPlayed(164.8, [40]), true, 'шестая на октаву выше');
  assert.equal(kidPlayed(220, [45]), true, 'пятая на октаву выше');
  assert.equal(kidPlayed(146.8, [40]), false, 'ре вместо ми');
  assert.equal(kidPlayed(659.3, [64]), false, 'первая струна: октаву выше не прощаем');
  assert.equal(kidPlayed(null, [40]), false);
});
