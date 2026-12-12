import { test } from 'node:test';
import assert from 'node:assert/strict';
import { starsFromScores, navigate, clampStart, blockSpans } from '../app/js/core/lesson-flow.js';

test('звёзды: нет оценённых шагов — три', () => {
  assert.equal(starsFromScores([]), 3);
  assert.equal(starsFromScores([null, null]), 3);
});
test('звёзды: пороги 0.85 и 0.6', () => {
  assert.equal(starsFromScores([1, 1]), 3);
  assert.equal(starsFromScores([0.85]), 3);
  assert.equal(starsFromScores([0.84]), 2);
  assert.equal(starsFromScores([0.6]), 2);
  assert.equal(starsFromScores([0.59]), 1);
  assert.equal(starsFromScores([0]), 1);
});
test('звёзды: null пропускаются, среднее по оценённым', () => {
  assert.equal(starsFromScores([1, null, 0.5, null]), 2); // 0.75
  assert.equal(starsFromScores([undefined, 1]), 3);
});
test('навигация: done идёт вперёд и заканчивает на последнем шаге', () => {
  assert.deepEqual(navigate({ i: 0, n: 3 }, 'done'), { i: 1, n: 3, finished: false, left: false });
  assert.equal(navigate({ i: 2, n: 3 }, 'done').finished, true);
  assert.equal(navigate({ i: 2, n: 3 }, 'done').i, 2);
});
test('навигация: back не уходит ниже нуля, again стоит на месте', () => {
  assert.equal(navigate({ i: 0, n: 3 }, 'back').i, 0);
  assert.equal(navigate({ i: 2, n: 3 }, 'back').i, 1);
  assert.equal(navigate({ i: 1, n: 3 }, 'again').i, 1);
  assert.equal(navigate({ i: 1, n: 3 }, 'again').finished, false);
});
test('навигация: exit — это «ушёл», а не «закончил»', () => {
  const r = navigate({ i: 1, n: 3 }, 'exit');
  assert.equal(r.left, true);
  assert.equal(r.finished, false);
  assert.throws(() => navigate({ i: 0, n: 1 }, 'boom'));
});
test('стартовый шаг: мусор превращается в 0', () => {
  assert.equal(clampStart(2, 5), 2);
  assert.equal(clampStart(9, 5), 0);
  assert.equal(clampStart(-1, 5), 0);
  assert.equal(clampStart('3', 5), 0);
  assert.equal(clampStart(undefined, 5), 0);
});
test('блоки: порядок и границы', () => {
  const sp = blockSpans([{ block: 'ritual' }, { block: 'ritual' }, { block: 'new' }, { block: 'final' }]);
  assert.deepEqual(sp, [{ block: 'ritual', first: 0, last: 1 }, { block: 'new', first: 2, last: 2 }, { block: 'final', first: 3, last: 3 }]);
});
