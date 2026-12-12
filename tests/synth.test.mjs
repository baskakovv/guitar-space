import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPluck } from '../app/js/audio/synth.js';
import { detectPitch } from '../app/js/core/pitch.js';
import { midiToFreq } from '../app/js/core/notes.js';

const SR = 44100;
for (const [name, midi] of [['E2', 40], ['G3', 55], ['B3', 59], ['E4', 64], ['A2', 45], ['D3', 50]]) {
  test(`renderPluck ${name} в строю (±5 центов)`, () => {
    const f = midiToFreq(midi);
    const buf = renderPluck(f, SR, 1.8);
    const win = buf.slice(Math.floor(SR * 0.15), Math.floor(SR * 0.15) + 8192);
    const r = detectPitch(win, SR);
    assert.ok(r, 'pitch found');
    const cents = 1200 * Math.log2(r.freq / f);
    assert.ok(Math.abs(cents) <= 5, `${name}: ${cents.toFixed(2)} cents`);
  });
}

test('renderPluck нормирован и не NaN', () => {
  const b = renderPluck(110, SR, 0.5);
  let peak = 0;
  for (const x of b) { assert.ok(Number.isFinite(x)); peak = Math.max(peak, Math.abs(x)); }
  assert.ok(Math.abs(peak - 1) < 1e-6);
});
