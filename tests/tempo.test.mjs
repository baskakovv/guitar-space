import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPO_STEPS, slower, faster, baseTempo, effectiveTempo, suggest } from '../app/js/core/tempo.js';

test('ступени темпа', () => {
  assert.deepEqual(TEMPO_STEPS, [40, 50, 60, 70, 80, 90]);
  assert.equal(slower(60), 50); assert.equal(slower(40), 40); assert.equal(faster(60), 70); assert.equal(faster(90), 90);
  assert.equal(slower(65), 60); assert.equal(faster(65), 70);
});
test('baseTempo: шаг > песня > уровень', () => {
  assert.equal(baseTempo({ tempo: 50 }, { tempo: { green: 55 } }, 'green'), 50);
  assert.equal(baseTempo({}, { tempo: { green: 55 } }, 'green'), 55);
  assert.equal(baseTempo({}, null, 'green'), 60); assert.equal(baseTempo({}, {}, 'yellow'), 70); assert.equal(baseTempo(null, null, 'red'), 80);
});
test('effectiveTempo: папин коэффициент → ближайшая ступень', () => {
  assert.equal(effectiveTempo(60, { tempoFactor: 1 }), 60);
  assert.equal(effectiveTempo(60, { tempoFactor: 0.8 }), 50);
  assert.equal(effectiveTempo(80, { tempoFactor: 0.8 }), 60);
  assert.equal(effectiveTempo(70, { tempoFactor: 0.8 }), 60);
  assert.equal(effectiveTempo(60, {}), 60);
  assert.equal(effectiveTempo(40, { tempoFactor: 0.8 }), 40);
});
test('suggest', () => {
  assert.equal(suggest(0.5, 60, 60), 'slower'); assert.equal(suggest(0.5, 40, 60), null);
  assert.equal(suggest(0.9, 50, 60), 'back'); assert.equal(suggest(0.9, 60, 60), null);
  assert.equal(suggest(0.7, 50, 60), null);
});
test('startTempo: папин коэффициент действует на стартовый темп', async () => {
  const { startTempo } = await import('../app/js/core/tempo.js');
  assert.equal(startTempo(60, { tempoFactor: 0.8 }), 50); assert.equal(startTempo(50, { tempoFactor: 0.8 }), 40);
  assert.equal(startTempo(60, { tempoFactor: 1 }), 60); assert.equal(startTempo(60, undefined), 60);
});
