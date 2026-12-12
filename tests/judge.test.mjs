import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeSong } from '../app/js/core/judge.js';
import { midiToFreq } from '../app/js/core/notes.js';

const events = [0, 1, 2, 3].map(beat => ({ beat, durBeats: 1, midis: [64], sf: ['1-0'], bar: 0, formIdx: 0 }));
const E4 = midiToFreq(64), G3 = midiToFreq(55);
const o = { msPerBeat: 1000, startMs: 0 };
const on = (offs, freq = E4) => offs.map((d, i) => ({ tMs: i * 1000 + d, freq }));

test('всё вовремя и верно → 4 hit, 1, 3 звезды', () => {
  const r = judgeSong(events, on([0, 0, 0, 0]), o);
  assert.deepEqual(r.results, ['hit', 'hit', 'hit', 'hit']);
  assert.equal(r.accuracy, 1); assert.equal(r.stars, 3);
});
test('+150 мс → hit, +250 мс → miss', () => {
  assert.equal(judgeSong(events, on([150, 0, 0, 0]), o).results[0], 'hit');
  assert.equal(judgeSong(events, on([250, 0, 0, 0]), o).results[0], 'miss');
});
test('верное время, но G3 → wrong; 2 hit + 2 wrong → 0.75, 2 звезды', () => {
  const ons = [...on([0, 0]), ...[2, 3].map(i => ({ tMs: i * 1000, freq: G3 }))];
  const r = judgeSong(events, ons, o);
  assert.deepEqual(r.results, ['hit', 'hit', 'wrong', 'wrong']);
  assert.equal(r.accuracy, 0.75); assert.equal(r.stars, 2);
});
test('нет атак → все miss, 1 звезда', () => {
  const r = judgeSong(events, [], o);
  assert.deepEqual(r.results, ['miss', 'miss', 'miss', 'miss']);
  assert.equal(r.accuracy, 0); assert.equal(r.stars, 1);
});
test('одна атака не засчитывается двум нотам', () => {
  const ev = [0, 0.1].map(beat => ({ beat, durBeats: 1, midis: [64], sf: ['1-0'], bar: 0, formIdx: 0 }));
  const r = judgeSong(ev, [{ tMs: 50, freq: E4 }], o);
  assert.equal(r.results.filter(x => x === 'hit').length, 1);
  assert.equal(r.results.filter(x => x === 'miss').length, 1);
});
test('latencyMs 100: атака на +100 точная; без поправки +100 тоже hit, +250 с поправкой hit', () => {
  assert.equal(judgeSong(events, on([100, 100, 100, 100]), { ...o, latencyMs: 100 }).accuracy, 1);
  assert.equal(judgeSong(events, on([250, 0, 0, 0]), { ...o, latencyMs: 100 }).results[0], 'hit');
  assert.equal(judgeSong(events, on([250, 0, 0, 0]), o).results[0], 'miss');
});
test('другая октава → wrong; freq null → wrong', () => {
  assert.equal(judgeSong(events.slice(0, 1), [{ tMs: 0, freq: E4 * 2 }], o).results[0], 'wrong');
  assert.equal(judgeSong(events.slice(0, 1), [{ tMs: 0, freq: null }], o).results[0], 'wrong');
});
test('звёзды: 0.6 → 2, ниже → 1', () => {
  const ev = Array.from({ length: 5 }, (_, i) => ({ beat: i, durBeats: 1, midis: [64], sf: ['1-0'], bar: 0, formIdx: 0 }));
  assert.equal(judgeSong(ev, on([0, 0, 0]), o).stars, 2); // 3/5 = 0.6
  assert.equal(judgeSong(ev, on([0, 0]), o).stars, 1);
});

// ---- строгая оценка и компенсация задержки (план 2026-12-13) ----
import { resolveLatencyMs } from '../app/js/core/perform.js';

test('Review Focus 1: планшет опаздывает на 150 мс — с задержкой из AEC три звезды', () => {
  const { ms } = resolveLatencyMs({ aecDelayMs: 120, aecConverged: true });
  const r = judgeSong(events, on([150, 150, 150, 150]), { ...o, latencyMs: ms, strict: true });
  assert.equal(r.stars, 3);
});
test('Review Focus 1: задержка неизвестна — окно 400 мс даёт ≥ 2 звёзд', () => {
  const { known } = resolveLatencyMs({});
  assert.equal(known, false);
  const r = judgeSong(events, on([150, 150, 150, 150]), { ...o, windowMs: 400, strict: true });
  assert.ok(r.stars >= 2);
});
test('Review Focus 2: шестая струна, услышанная на октаву выше, — попадание и в строгой оценке', () => {
  const ev = [0, 1, 2, 3].map(beat => ({ beat, durBeats: 1, midis: [40], sf: ['6-0'], bar: 0, formIdx: 0 }));
  const r = judgeSong(ev, on([0, 0, 0, 0], 164.81), { ...o, strict: true });
  assert.deepEqual(r.results, ['hit', 'hit', 'hit', 'hit']);
  assert.equal(r.stars, 3);
});
test('Review Focus 3: 20 случайных атак по нужной струне вокруг 4 нот — меньше двух звёзд при strict', () => {
  const ons = Array.from({ length: 20 }, (_, i) => ({ tMs: i * 150 - 50, freq: E4 })); // каждые 150 мс
  const r = judgeSong(events, ons, { ...o, strict: true });
  assert.ok(r.stars < 2, `stars ${r.stars}`);
  assert.ok(r.extra >= 15);
  // без strict лишние атаки не мешают
  assert.ok(judgeSong(events, ons, o).stars >= 2);
});
test('strict: не та нота весит 0, а лишние атаки в пределах ceil(0,25·n) бесплатны', () => {
  const ons = [...on([0, 0]), ...[2, 3].map(i => ({ tMs: i * 1000, freq: G3 }))];
  const r = judgeSong(events, ons, { ...o, strict: true });
  assert.deepEqual(r.results, ['hit', 'hit', 'wrong', 'wrong']);
  assert.equal(r.accuracy, 0.5);
  const withOne = judgeSong(events, [...on([0, 0, 0, 0]), { tMs: 500, freq: E4 }], { ...o, strict: true });
  assert.equal(withOne.extra, 1);
  assert.equal(withOne.accuracy, 1);
  const withTwo = judgeSong(events, [...on([0, 0, 0, 0]), { tMs: 500, freq: E4 }, { tMs: 1500, freq: E4 }], { ...o, strict: true });
  assert.equal(withTwo.accuracy, 4 / 5);
});
