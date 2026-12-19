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

import { seedScores } from '../app/js/core/lesson-flow.js';
test('навигация: края — again и back на последнем шаге, n=1', () => {
  assert.deepEqual(navigate({ i: 2, n: 3 }, 'again'), { i: 2, n: 3, finished: false, left: false });
  assert.equal(navigate({ i: 2, n: 3 }, 'back').i, 1);
  assert.equal(navigate({ i: 0, n: 1 }, 'done').finished, true);
  assert.equal(navigate({ i: 0, n: 1 }, 'back').i, 0);
});
test('clampStart: 0, NaN, 1.5', () => {
  assert.equal(clampStart(0, 3), 0);
  assert.equal(clampStart(NaN, 3), 0);
  assert.equal(clampStart(1.5, 3), 0);
  assert.equal(clampStart(1, 3), 1);
  assert.equal(clampStart(3, 3), 0);
});
test('blockSpans([]) — пусто', () => { assert.deepEqual(blockSpans([]), []); });
test('seedScores: только для этого урока и шага', () => {
  const cur = { lessonId: 'K1', step: 4, scores: [1, null, 0.5, 'x'] };
  assert.deepEqual(seedScores(cur, 'K1', 4), [1, null, 0.5, null]);
  assert.deepEqual(seedScores(cur, 'K1', 3), []);
  assert.deepEqual(seedScores(cur, 'K2', 4), []);
  assert.deepEqual(seedScores(null, 'K1', 0), []);
  assert.deepEqual(seedScores({ lessonId: 'K1', step: 0 }, 'K1', 0), []);
});

import { resumeFrom, stepFingerprint } from '../app/js/core/lesson-flow.js';
test('resumeFrom: отпечаток совпал — продолжаем; нет отпечатка или урок переписан — с нуля и без оценок', () => {
  const steps = [{ type: 'say', id: 'A-1' }, { type: 'play', prompt: { id: 'A-2' } }, { type: 'finish' }];
  assert.equal(stepFingerprint(steps, 1), '3:A-2');
  const cur = { lessonId: 'A', step: 1, scores: [0.5], fp: '3:A-2' };
  assert.deepEqual(resumeFrom(cur, 'A', 1, steps), { i: 1, scores: [0.5] });
  assert.deepEqual(resumeFrom({ ...cur, fp: undefined }, 'A', 1, steps), { i: 0, scores: [] }); // старое сохранение
  assert.deepEqual(resumeFrom({ ...cur, fp: '23:A-2' }, 'A', 1, steps), { i: 0, scores: [] }); // урок стал короче
  assert.deepEqual(resumeFrom({ ...cur, fp: '3:A-9' }, 'A', 1, steps), { i: 0, scores: [] }); // на шаге другой шаг
  assert.deepEqual(resumeFrom(cur, 'B', 1, steps), { i: 1, scores: [] }); // сохранения этого урока нет: шаг как просили
});

test('visibleSteps: шаг с after виден, только когда тот урок пройден', async () => {
  const { visibleSteps } = await import('../app/js/core/lesson-flow.js');
  const steps = [{ type: 'say' }, { type: 'fingers', after: 'Z11' }, { type: 'song' }];
  assert.deepEqual(visibleSteps(steps, {}).map((s) => s.type), ['say', 'song']);
  assert.deepEqual(visibleSteps(steps, { Z11: { stars: 2 } }).map((s) => s.type), ['say', 'fingers', 'song']);
  assert.deepEqual(visibleSteps(steps, undefined).map((s) => s.type), ['say', 'song']);
});
