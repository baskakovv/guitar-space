import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayLogic, fingerForTarget } from '../app/js/steps/play-logic.js';
import { createTuneLogic } from '../app/js/steps/tune-logic.js';
import { makeEarRounds } from '../app/js/steps/ear-logic.js';
import { patternToBeats, judgeEcho, judgePulse } from '../app/js/steps/echo-logic.js';

function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

test('play: лесенка 6-5-4-3 ×2', () => { const p = createPlayLogic({ targets: [6, 5, 4, 3], count: 2 });
  assert.equal(p.feed({ string: 6, tMs: 0 }).kind, 'hit'); assert.equal(p.feed({ string: 6, tMs: 500 }).kind, 'wrong');
  for (const s of [5, 4, 3, 6, 5, 4, 3]) p.feed({ string: s, tMs: 1000 }); assert.ok(p.isDone()); assert.equal(p.score(), 8 / 9); });
test('play: idle через 20 с и только один раз', () => { const p = createPlayLogic({ targets: [1], count: 4 });
  assert.equal(p.tick(19000), null); assert.equal(p.tick(20001), 'idle'); assert.equal(p.tick(25000), null); });
test('play: после hit idle снова отсчитывается', () => { const p = createPlayLogic({ targets: [1], count: 4 });
  p.tick(20001); p.feed({ string: 1, tMs: 21000 });
  assert.equal(p.tick(30000), null); assert.equal(p.tick(41001), 'idle'); });
test('play: «Получилось ✓» без микрофона завершает шаг', () => { const p = createPlayLogic({ targets: [6], count: 8 }); p.confirm(); assert.ok(p.isDone()); assert.equal(p.score(), null); });
test('play: подтверждено после половины — оценка по попаданиям', () => {
  const p = createPlayLogic({ targets: [6], count: 4 });
  p.feed({ string: 6, tMs: 0 }); p.feed({ string: 6, tMs: 1 }); p.feed({ string: 6, tMs: 2 }); p.confirm();
  assert.equal(p.score(), 1); });
test('play: оценка не ниже 0.5', () => {
  const p = createPlayLogic({ targets: [6], count: 1 });
  for (let i = 0; i < 9; i++) p.feed({ string: 5, tMs: i }); p.feed({ string: 6, tMs: 10 });
  assert.equal(p.score(), 0.5); });
test('play: string null игнорируется', () => { const p = createPlayLogic({ targets: [6], count: 1 }); assert.equal(p.feed({ string: null, tMs: 0 }).kind, 'ignored'); });
test('play: пальцы по струнам (R3)', () => {
  assert.deepEqual([6, 5, 4, 3, 2, 1].map(s => fingerForTarget('ima', s)), ['p', 'p', 'p', 'i', 'm', 'a']);
  assert.equal(fingerForTarget('im', 3), 'i'); assert.equal(fingerForTarget('im', 2), 'm');
  assert.equal(fingerForTarget('i', 3), 'i'); assert.equal(fingerForTarget('p', 6), 'p'); });
test('tune: держим 1 с в зелёной зоне → следующая струна', () => { const t = createTuneLogic({ strings: [6, 5] });
  t.feed({ freq: 82.41, tMs: 0 }); t.feed({ freq: 82.5, tMs: 1100 }); assert.equal(t.current(), 5);
  assert.equal(t.feed({ freq: 104, tMs: 1200 }).state, 'low'); });
test('tune: сорвали зелёную зону — отсчёт заново; чужая струна = other; skip', () => {
  const t = createTuneLogic({ strings: [6, 5] });
  t.feed({ freq: 82.41, tMs: 0 }); t.feed({ freq: 90, tMs: 500 }); t.feed({ freq: 82.41, tMs: 600 });
  t.feed({ freq: 82.41, tMs: 1300 }); assert.equal(t.current(), 6);
  assert.equal(t.feed({ freq: 146.8, tMs: 1400 }).state, 'other');
  t.feed({ freq: 82.41, tMs: 1700 }); t.feed({ freq: 82.41, tMs: 2800 }); assert.equal(t.current(), 5);
  t.skip(); assert.ok(t.isDone()); });
test('ear: детерминированно и без повторов подряд', () => { const r = makeEarRounds('high-low', [6, 1], 6, seeded(1));
  assert.equal(r.length, 6); assert.ok(r.every(x => (x.play[0] <= 3) === (x.answer === 'high')));
  for (let i = 1; i < r.length; i++) assert.notDeepEqual(r[i], r[i - 1]); });
test('ear: up-down, which-string, same-different', () => {
  const ud = makeEarRounds('up-down', [5, 4, 3], 8, seeded(2));
  assert.ok(ud.every(x => x.play.length === 2 && x.play[0] !== x.play[1] && (x.answer === 'up') === (x.play[1] < x.play[0])));
  const ws = makeEarRounds('which-string', [6, 5, 4], 6, seeded(3));
  assert.ok(ws.every(x => x.answer === String(x.play[0]) && x.options.length === 3));
  const sd = makeEarRounds('same-different', [6, 5, 4], 12, seeded(4));
  assert.ok(sd.every(x => (x.answer === 'same') === (x.play[0] === x.play[1])));
  assert.ok(sd.some(x => x.answer === 'same') && sd.some(x => x.answer === 'different')); });
test('echo: ритм', () => { assert.deepEqual(patternToBeats('ta ti-ti ta-a sh ta'), { onsets: [0, 1, 1.5, 2, 5], totalBeats: 6 });
  assert.equal(judgeEcho([0, 1, 2], [5000, 6100, 7050], 1000).ok, true);
  assert.equal(judgeEcho([0, 1, 2], [5000, 6500, 7000], 1000).timingOk, false);
  assert.equal(judgeEcho([0, 1, 2], [5000, 6000], 1000).countOk, false); });
test('pulse', () => { assert.equal(judgePulse([0, 1010, 1990, 3020], 1000).steady, true);
  assert.equal(judgePulse([0, 500, 1400, 2500], 1000).steady, false); });
test('play: reset заново запускает отсчёт бездействия', () => { const p = createPlayLogic({ targets: [1], count: 4 });
  p.reset(30000); assert.equal(p.tick(45000), null); assert.equal(p.tick(50001), 'idle'); });
