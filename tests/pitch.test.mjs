import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectPitch, rms } from '../app/js/core/pitch.js';
import { createOnsetDetector } from '../app/js/core/onset.js';

// Детерминированный ГПСЧ (mulberry32)
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise(n, seed = 1, amp = 1) {
  const r = prng(seed);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) b[i] = (r() * 2 - 1) * amp;
  return b;
}

function pluck(freq, sr = 48000, n = 4096) {
  const r = prng(42);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let s = 0;
    for (let k = 1; k <= 6; k++) s += Math.sin(2 * Math.PI * freq * k * t) / k;
    b[i] = s * Math.exp(-t * 3) + 0.01 * (r() * 2 - 1);
  }
  return b;
}

for (const f of [82.41, 110, 146.83, 196, 246.94, 329.63, 392, 440]) {
  test(`YIN ${f}`, () => {
    const r = detectPitch(pluck(f), 48000);
    assert.ok(r && Math.abs(1200 * Math.log2(r.freq / f)) < 10, JSON.stringify(r));
  });
}

test('тишина → null', () => assert.equal(detectPitch(new Float32Array(4096), 48000), null));

test('белый шум → null или clarity < 0.85', () => {
  const r = detectPitch(noise(4096), 48000);
  assert.ok(!r || r.clarity < 0.85);
});

test('rms', () => {
  assert.equal(rms(new Float32Array(100)), 0);
  assert.ok(Math.abs(rms(new Float32Array(100).fill(0.5)) - 0.5) < 1e-6);
});

test('одна атака', () => {
  const d = createOnsetDetector();
  const series = [...Array(10).fill(0.002), 0.08, 0.06, 0.05, 0.04, 0.03];
  assert.equal(series.filter((v, i) => d(v, i * 25)).length, 1);
});

// Базовый шум ~0.002 каждые 25 мс; пики 0.08 в произвольные моменты (не обязательно на сетке).
function countOnsets(spikesAt) {
  const events = [];
  for (let t = 0; t <= 800; t += 25) events.push([t, 0.002]);
  for (const t of spikesAt) events.push([t, 0.08]);
  events.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const d = createOnsetDetector();
  let n = 0;
  for (const [t, v] of events) if (d(v, t)) n++;
  return n;
}

test('две атаки через 300 мс → 2', () => assert.equal(countOnsets([250, 550]), 2));
test('две атаки через 80 мс → 1', () => assert.equal(countOnsets([250, 330]), 1));
test('пауза 100 мс (< 120) → 1', () => assert.equal(countOnsets([250, 350]), 1));
test('пауза ровно 120 мс → 2', () => assert.equal(countOnsets([250, 370]), 2));

test('ровный гул не даёт серии атак', () => {
  const d = createOnsetDetector();
  let n = 0;
  for (let i = 0; i < 200; i++) n += d(0.05, i * 25);
  assert.ok(n <= 1);
});
