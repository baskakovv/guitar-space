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
