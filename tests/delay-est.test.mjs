// Оценка задержки: повторяющийся колокольчик не должен «гулять», бас не должен прилипать к краю диапазона.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDelayTracker, estimateDelay } from '../app/js/core/delay-est.js';
import { rng, makeRoomIR, roomEcho, renderBell, renderAppPluck, noise } from './fixtures/aec-signals.mjs';

const SR = 48000;

function place(n, sr, hits, mk) {
  const sig = new Float64Array(n);
  for (const t of hits) {
    const b = mk();
    const i0 = Math.round(t * sr);
    for (let i = 0; i < b.length && i0 + i < n; i++) sig[i0 + i] += b[i];
  }
  return sig;
}
function scenario(kind, seed, delayMs, secs = 12) {
  const r = rng(seed * 31 + 7);
  const n = Math.round(SR * secs);
  const hits = [];
  for (let t = 0.2; t < secs - 0.5; t += 0.6) hits.push(t);
  const ref = kind === 'bell'
    ? place(n, SR, hits, () => renderBell(SR, 659.25, 0.25, 0.5)) // один и тот же E5 снова и снова
    : place(n, SR, hits.filter((_, i) => i % 3 === 0), () => renderAppPluck(SR, 82.41, r, 0.3, 1.2)); // только бас E2
  const ir = makeRoomIR(SR, r, { tailMs: 100 });
  const mic = roomEcho(ref, SR, ir, { delayMs, gain: 0.7 });
  const nz = noise(n, r, -55);
  for (let i = 0; i < n; i++) mic[i] += nz[i];
  return { ref, mic, n };
}
function runTracker(ref, mic, n) {
  const tr = createDelayTracker({ sampleRate: SR, maxDelayMs: 400 });
  const B = 128, trace = [];
  const a = new Float32Array(B), b = new Float32Array(B);
  for (let i = 0; i + B <= n; i += B) {
    for (let j = 0; j < B; j++) { a[j] = ref[i + j]; b[j] = mic[i + j]; }
    tr.pushBlock(a, b, B);
    tr.work();
    trace.push({ t: (i + B) / SR, ms: tr.state.delayMs });
  }
  return trace;
}

test('повторяющийся колокольчик: оценка не гуляет больше ±2 мс', () => {
  for (const seed of [1, 2, 3, 4]) {
    for (const d of [120, 250]) {
      const { ref, mic, n } = scenario('bell', seed, d);
      const trace = runTracker(ref, mic, n);
      const seen = trace.filter((p) => p.ms != null && p.t > 4);
      for (const p of seen) assert.ok(Math.abs(p.ms - d) <= 2, `seed ${seed}, ${d} мс: в ${p.t.toFixed(1)} с оценка ${p.ms.toFixed(1)}`);
    }
  }
});

test('только бас: не прилипаем к краю 0–400 мс, ответ верный либо «неизвестно»', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { ref, mic, n } = scenario('bass', seed, 121);
    const trace = runTracker(ref, mic, n);
    for (const p of trace) if (p.ms != null) assert.ok(Math.abs(p.ms - 121) <= 3, `seed ${seed}: в ${p.t.toFixed(1)} с оценка ${p.ms.toFixed(1)}`);
    const once = estimateDelay(ref, mic, SR, 400);
    if (once.delayMs != null && once.confidence >= 0.12) assert.ok(Math.abs(once.delayMs - 121) <= 3 || once.delayMs === null, `seed ${seed}: разовая ${once.delayMs}`);
    assert.ok(!(once.delayMs > 395), `seed ${seed}: край диапазона ${once.delayMs}`);
  }
});
