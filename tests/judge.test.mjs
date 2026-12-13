import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeSong, estimateLatency } from '../app/js/core/judge.js';
import { midiToFreq } from '../app/js/core/notes.js';

const events = [0, 1, 2, 3].map(beat => ({ beat, durBeats: 1, midis: [64], sf: ['1-0'], bar: 0, formIdx: 0 }));
const E4 = midiToFreq(64), G3 = midiToFreq(55), A2 = midiToFreq(45);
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
test('мягкий ритм (фото папы): все 16 нот сыграны, 18 лишних звуков (большой палец ложится на 5-ю, звон) — 100 %, а не 53 %', () => {
  const ev = Array.from({ length: 16 }, (_, i) => ({ beat: i, durBeats: 1, midis: [64], sf: ['1-0'], bar: 0, formIdx: 0 }));
  const notes = ev.map((e, i) => ({ tMs: i * 1000 + [0, 40, -90, 120][i % 4], freq: E4 }));
  const noise = Array.from({ length: 18 }, (_, i) => ({ tMs: (i % 16) * 1000 + 380 + (i >= 16 ? 200 : 0), freq: i % 2 ? A2 : null }));
  const ons = [...notes, ...noise].sort((a, b) => a.tMs - b.tMs);
  const strict = judgeSong(ev, ons, { ...o, strict: true });
  assert.equal(strict.accuracy.toFixed(3), (16 / 30).toFixed(3), 'строгий счёт — как на фото');
  const soft = judgeSong(ev, ons, { ...o, strict: true, extraFreeShare: 2 });
  assert.equal(soft.accuracy, 1);
  assert.equal(soft.stars, 3);
  // а бренчание наугад (20 ударов на 4 ноты) и в мягком режиме не проходит
  const spam = Array.from({ length: 20 }, (_, i) => ({ tMs: i * 150 - 50, freq: E4 }));
  assert.ok(judgeSong(events, spam, { ...o, strict: true, extraFreeShare: 2 }).stars < 2);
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

// ---- Fix round 1: разбор целиком (без каскада) и замер задержки ----
test('пропущенная нота не сдвигает остальные: окно 400 мс, восьмые по 300 мс', () => {
  const ev = Array.from({ length: 8 }, (_, k) => ({ beat: k * 0.3, durBeats: 0.3, midis: [k % 2 ? 55 : 64] }));
  const ons = ev.filter((_, k) => k !== 2).map((e) => ({ tMs: e.beat * 1000, freq: midiToFreq(e.midis[0]) }));
  const r = judgeSong(ev, ons, { ...o, windowMs: 400, strict: true });
  assert.deepEqual(r.results, ['hit', 'hit', 'miss', 'hit', 'hit', 'hit', 'hit', 'hit']);
});
test('верная высота важнее близости: не та нота рядом не перехватывает атаку соседней', () => {
  // нота 0 (E4) пропущена, рядом (+150) — атака G3, она для ноты 1 (G3 на 300)
  const ev = [{ beat: 0, midis: [64] }, { beat: 0.3, midis: [55] }];
  const r = judgeSong(ev, [{ tMs: 280, freq: G3 }], { ...o, windowMs: 400 });
  assert.deepEqual(r.results, ['miss', 'hit']);
});
test('estimateLatency: медиана по нотам верной высоты; мало нот — ok: false', () => {
  const ev = Array.from({ length: 10 }, (_, k) => ({ beat: k, midis: [64] }));
  const jit = [0, 10, -10, 20, -20, 5, -5, 15, -15, 0];
  const e = estimateLatency(ev, ev.map((x, k) => ({ tMs: k * 1000 + 180 + jit[k], freq: E4 })), { startMs: 0, msPerBeat: 1000 });
  assert.equal(e.ok, true); assert.equal(e.n, 10);
  assert.ok(Math.abs(e.ms - 180) <= 5, `ms ${e.ms}`);
  assert.ok(e.iqr < 60);
  // атаки не той высоты не в счёт
  const g = estimateLatency(ev, ev.map((x, k) => ({ tMs: k * 1000 + 180, freq: G3 })), { startMs: 0, msPerBeat: 1000 });
  assert.deepEqual([g.ok, g.ms], [false, 0]);
  const few = estimateLatency(ev.slice(0, 4), ev.slice(0, 4).map((x, k) => ({ tMs: k * 1000 + 180, freq: E4 })), { startMs: 0, msPerBeat: 1000 });
  assert.equal(few.ok, false);
});
