import test from 'node:test';
import assert from 'node:assert/strict';
import { getMaster, softClip } from '../app/js/audio/context.js';

test('softClip: до 0,7 без изменений, выше — плавно, не выше 1', () => {
  for (const x of [0, 0.1, -0.5, 0.7, -0.7]) assert.equal(softClip(x), x);
  assert.ok(softClip(0.9) > 0.7 && softClip(0.9) < 0.9);
  assert.ok(softClip(5) <= 1 && softClip(-5) >= -1);
  assert.ok(softClip(1) > softClip(0.9), 'монотонно');
});

test('мастер: выход (опора) — после ограничителя, источники подключаются к входу', () => {
  const log = [];
  const node = (name) => ({ name, connect(d) { log.push(`${name}→${d.name ?? 'destination'}`); }, gain: { value: 0 } });
  const ctx = { destination: { name: 'destination' }, createGain: () => node('gain'), createWaveShaper: () => node('clip') };
  const m = getMaster(ctx);
  assert.deepEqual(log, ['gain→clip', 'clip→destination']);
  const ref = { name: 'worklet' };
  m.connect(ref);
  assert.equal(log.at(-1), 'clip→worklet'); // опора берётся с выхода ограничителя
  assert.equal(getMaster(ctx), m);
});
