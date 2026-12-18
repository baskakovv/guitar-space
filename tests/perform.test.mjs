import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LADDER_MIN, tempoLadder, passesGate, countIn, loopsForMinNotes, failAdvice, resolveLatencyMs } from '../app/js/core/perform.js';

test('лесенка темпа', () => {
  assert.equal(LADDER_MIN, 40);
  assert.deepEqual(tempoLadder(60), [40, 50, 60]);
  assert.deepEqual(tempoLadder(100), [60, 80, 100]);
  assert.deepEqual(tempoLadder(40), [40]);
  assert.deepEqual(tempoLadder(45), [40, 45]);
});
test('порог «Дальше»: ≥ 2★ при темпе ≥ 40', () => {
  assert.equal(passesGate(2, 40), true);
  assert.equal(passesGate(3, 60), true);
  assert.equal(passesGate(1, 80), false);
  assert.equal(passesGate(3, 35), false);
});
test('отсчёт: 4/4, 3/4 — два такта; 2/4 — четыре такта; прочее — два такта, счёт по кругу 1..4', () => {
  assert.deepEqual(countIn(4), { bars: 2, ids: ['C-count-1', 'C-count-2', 'C-count-3', 'C-count-4', 'C-count-1', 'C-count-2', 'C-count-3', 'C-count-4'] });
  assert.deepEqual(countIn(3), { bars: 2, ids: ['C-count-1', 'C-count-2', 'C-count-3', 'C-count-1', 'C-count-2', 'C-count-3'] });
  assert.equal(countIn(2).bars, 4);
  assert.deepEqual(countIn(2).ids, ['C-count-1', 'C-count-2', 'C-count-1', 'C-count-2', 'C-count-1', 'C-count-2', 'C-count-1', 'C-count-2']);
  const six = countIn(6);
  assert.equal(six.bars, 2);
  assert.equal(six.ids.length, 12);
  assert.ok(six.ids.every(id => /^C-count-[1-4]$/.test(id)));
});
test('петля короткого куска', () => {
  assert.equal(loopsForMinNotes(2), 3);
  assert.equal(loopsForMinNotes(4), 3);
  assert.equal(loopsForMinNotes(5), 2);
  assert.equal(loopsForMinNotes(12), 1);
});
test('совет после трёх провалов подряд', () => {
  assert.equal(failAdvice(2), null);
  assert.equal(failAdvice(3), 'slow-or-rehearse');
  assert.equal(failAdvice(5), 'slow-or-rehearse');
});
test('resolveLatencyMs: четыре ветки по приоритету', () => {
  assert.deepEqual(resolveLatencyMs({ manualMs: 90, aecDelayMs: 120, aecConverged: true, measuredMs: 50 }), { ms: 90, known: true });
  assert.deepEqual(resolveLatencyMs({ manualMs: 0, aecDelayMs: 120, aecConverged: true, measuredMs: 50 }), { ms: 150, known: true });
  assert.deepEqual(resolveLatencyMs({ manualMs: 0, aecDelayMs: 120, aecConverged: false, measuredMs: 50 }), { ms: 50, known: true });
  assert.deepEqual(resolveLatencyMs({ aecDelayMs: null, aecConverged: true, measuredMs: null }), { ms: 0, known: false });
});
