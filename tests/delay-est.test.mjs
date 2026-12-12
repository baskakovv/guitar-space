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
function scenario(kind, seed, delayMs, secs = 12, scale = 1) {
  const r = rng(seed * 31 + 7);
  const n = Math.round(SR * secs);
  const hits = [];
  for (let t = 0.2; t < secs - 0.5; t += 0.6) hits.push(t);
  const ref = kind === 'bell'
    ? place(n, SR, hits, () => renderBell(SR, 659.25, 0.25, 0.5)) // один и тот же E5 снова и снова
    : place(n, SR, hits.filter((_, i) => i % 3 === 0), () => renderAppPluck(SR, 82.41, r, 0.3, 1.2)); // только бас E2
  const ir = makeRoomIR(SR, r, { tailMs: 100 });
  for (let i = 0; i < n; i++) ref[i] *= scale; // тихая опора: 0,1× = −20 дБ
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
    trace.push({ t: (i + B) / SR, ms: tr.state.delayMs, waiting: tr.state.waiting });
  }
  const lockAt = trace.find((p) => p.ms != null)?.t ?? null;
  return { trace, lockAt, lockedBy: tr.state.lockedBy };
}

test('повторяющийся колокольчик: захват к 3,5 с, после захвата ±2 мс', () => {
  for (const seed of [1, 2, 3, 4]) {
    for (const d of [120, 250]) {
      const { ref, mic, n } = scenario('bell', seed, d);
      const { trace, lockAt } = runTracker(ref, mic, n);
      assert.ok(lockAt !== null && lockAt <= 3.5, `seed ${seed}, ${d} мс: захват в ${lockAt}`);
      for (const p of trace.filter((q) => q.t >= lockAt)) assert.ok(p.ms != null && Math.abs(p.ms - d) <= 2, `seed ${seed}, ${d} мс: в ${p.t.toFixed(1)} с оценка ${p.ms}`);
      for (const p of trace.filter((q) => q.t < lockAt && q.t > 1.5)) assert.equal(p.waiting, true, 'до захвата state.waiting');
      assert.equal(trace.at(-1).waiting, false);
    }
  }
});

test('тихий колокольчик (0,1×): захват через запасной путь к 4,5 с, без блуждания', () => {
  for (const seed of [1, 2, 3, 4]) {
    for (const d of [120, 250]) {
      const { ref, mic, n } = scenario('bell', seed, d, 12, 0.1);
      const { trace, lockAt, lockedBy } = runTracker(ref, mic, n);
      assert.equal(lockedBy, 'vote', `seed ${seed}, ${d} мс: захват должен быть запасным путём`);
      assert.ok(lockAt !== null && lockAt <= 4.5, `seed ${seed}, ${d} мс: захват в ${lockAt}`);
      for (const p of trace.filter((q) => q.t >= lockAt)) assert.ok(Math.abs(p.ms - d) <= 2, `seed ${seed}, ${d} мс: в ${p.t.toFixed(1)} с оценка ${p.ms}`);
    }
  }
});

test('только бас: либо «неизвестно» всё время, либо после захвата верно; край 0–400 мс не берём', () => {
  let locked = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { ref, mic, n } = scenario('bass', seed, 121);
    const { trace, lockAt } = runTracker(ref, mic, n);
    if (lockAt === null) {
      assert.ok(trace.every((p) => p.ms === null), `seed ${seed}: null всё время`);
    } else {
      locked++;
      for (const p of trace.filter((q) => q.t >= lockAt)) assert.ok(p.ms != null && Math.abs(p.ms - 121) <= 3, `seed ${seed}: в ${p.t.toFixed(1)} с оценка ${p.ms}`);
    }
    const once = estimateDelay(ref, mic, SR, 400);
    if (once.delayMs !== null) assert.ok(Math.abs(once.delayMs - 121) <= 3, `seed ${seed}: разовая ${once.delayMs}`);
    assert.ok(trace.every((p) => p.ms === null || p.ms <= 395), `seed ${seed}: захват у края диапазона`);
    assert.ok(!(once.delayMs > 395), `seed ${seed}: разовая у края диапазона`);
  }
  assert.ok(locked >= 4, `захватил только ${locked} из 6`);
});

test('нет согласия (шум вместо эха): задержка null и waiting после 8 с — запасной срок работает только при согласии', () => {
  for (const seed of [1, 2, 3]) {
    const r = rng(seed * 17 + 3);
    const { ref, n } = scenario('bell', seed, 120);
    const mic = noise(n, r, -30); // микрофон не связан с опорой
    const { trace, lockAt } = runTracker(ref, mic, n);
    assert.equal(lockAt, null, `seed ${seed}: захват без эха в ${lockAt}`);
    const p = trace.find((q) => q.t >= 8);
    assert.equal(p.ms, null);
    assert.equal(p.waiting, true);
  }
});
