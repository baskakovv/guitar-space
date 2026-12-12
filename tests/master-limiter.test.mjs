import test from 'node:test';
import assert from 'node:assert/strict';
import { getMaster, softClip, clipCurve, CLIP_IN } from '../app/js/audio/context.js';

// как WaveShaper: вход зажат в [−1, 1], линейная интерполяция по кривой
function shaper(curve, x) {
  const v = Math.max(-1, Math.min(1, x));
  const pos = ((v + 1) / 2) * (curve.length - 1);
  const i = Math.floor(pos), f = pos - i;
  return i >= curve.length - 1 ? curve[curve.length - 1] : curve[i] * (1 - f) + curve[i + 1] * f;
}
const node = (x) => shaper(clipCurve(), x / CLIP_IN);

test('softClip: до 0,7 без изменений, выше — плавно, монотонно', () => {
  for (const x of [0, 0.1, -0.5, 0.7, -0.7]) assert.equal(softClip(x), x);
  assert.ok(softClip(0.9) > 0.7 && softClip(0.9) < 0.9);
  assert.ok(softClip(1) > softClip(0.9));
});

test('узел реально делает то же: линейно до 0,7, потолок ≈ 1,0 даже для входа 2–4 (голос + синтезатор)', () => {
  for (const x of [0.05, -0.3, 0.69]) assert.ok(Math.abs(node(x) - x) < 2e-3, `x=${x}: ${node(x)}`);
  for (const x of [1, 1.5, 2, 3.9, 10, -10]) assert.ok(Math.abs(node(x)) <= 1 && Math.abs(node(x)) >= 0.9, `x=${x}: ${node(x)}`);
  assert.equal(node(0), 0);
  assert.ok(node(2) > node(1.2));
});

test('мастер: источники → вход; master.ref — выход ограничителя, он же идёт в destination', () => {
  const log = [];
  const mk = (name) => ({ name, gain: { value: 0 }, connect(d) { log.push(`${name}→${d.name ?? 'destination'}`); return d; } });
  const ctx = { destination: { name: 'destination' }, createGain: () => mk('gain'), createWaveShaper: () => mk('clip') };
  const m = getMaster(ctx);
  assert.equal(log.at(-1), 'gain→destination');
  assert.ok(log.includes('clip→gain'));
  assert.ok(m.ref && m.ref !== m, 'ref — другой узел');
  m.connect({ name: 'x' }); // обычный connect мастера не подменяется
  assert.equal(log.at(-1), 'gain→x');
  assert.equal(getMaster(ctx), m);
});
