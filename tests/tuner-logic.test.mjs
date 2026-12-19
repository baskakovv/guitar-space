// Тюнер «сам узнаёт струну» (docs/superpowers/specs/2026-12-19-tyuner-design.md): app/js/steps/tune-logic.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTuneLogic, nearestString } from '../app/js/steps/tune-logic.js';
import { OPEN_STRINGS, midiToFreq } from '../app/js/core/notes.js';

const F = (s, cents = 0) => midiToFreq(OPEN_STRINGS[s - 1].midi) * 2 ** (cents / 1200);
// звук: замер каждые 50 мс; cents — число или функция от времени с начала звука
function sound(t, s, from, ms, cents = 0, step = 50) {
  const out = [];
  for (let k = 0; k * step <= ms; k++) { const c = typeof cents === 'function' ? cents(k * step) : cents; out.push(t.feed({ freq: F(s, c), tMs: from + k * step })); }
  return out;
}
const last = (a) => a.filter(Boolean).at(-1);

test('узнаёт струну сама: ля — пятая; ми на октаву выше (обертон шестой) — шестая; ре вместо ми у шестой — шестая «сильно ниже», а не четвёртая', () => {
  assert.equal(nearestString(F(5)).string, 5);
  assert.equal(nearestString(F(6) * 2).string, 6);
  const t = createTuneLogic({});
  const r = last(sound(t, 6, 0, 400, -200));
  assert.deepEqual([r.string, r.state, r.far], [6, 'low', true]);
});

test('✓ по успокоившемуся звуку: всплеск атаки (+40 первые 0,25 с) не мешает, держится в ±10 полсекунды — ✓ и событие checked', () => {
  const t = createTuneLogic({});
  const rs = sound(t, 6, 0, 1200, (ms) => (ms < 250 ? 40 : 3));
  const at = rs.findIndex((r) => r?.checked === 6);
  assert.ok(at > 0, 'струна принята'); assert.ok(at * 50 >= 300 + 500 - 50, `не раньше успокоения и удержания: ${at * 50} мс`);
  assert.ok(t.checked().has(6));
  assert.equal(rs.filter((r) => r?.checked).length, 1, 'событие один раз');
});

test('✓ не ставится за +14 центов (порог ±10), даже если звук держится долго', () => {
  const t = createTuneLogic({});
  sound(t, 5, 0, 2000, 14); assert.equal(t.checked().has(5), false);
});

test('✓ по последнему звуку: настроенную шестую сыграли снова, она съехала на +25 — ✓ снят (lost)', () => {
  const t = createTuneLogic({});
  sound(t, 6, 0, 1200, 0); assert.ok(t.checked().has(6));
  const rs = sound(t, 6, 3000, 1200, 25);
  assert.ok(rs.some((r) => r?.lost === 6)); assert.equal(t.checked().has(6), false);
});

test('стрелка живая с первого замера, никакого «по очереди»: пятая, потом шестая, потом снова пятая', () => {
  const t = createTuneLogic({});
  assert.equal(last(sound(t, 5, 0, 300, -30)).string, 5);
  assert.equal(last(sound(t, 6, 1000, 300, 20)).string, 6);
  const r = last(sound(t, 5, 2000, 300, -8)); assert.deepEqual([r.string, r.state], [5, 'ok']);
});

test('затихло: итог — по успокоившейся части (+6), коридор — от +6 до всплеска +40', () => {
  const t = createTuneLogic({});
  sound(t, 4, 0, 1500, (ms) => (ms < 200 ? 40 : 6));
  const q = t.quiet();
  assert.equal(q.string, 4); assert.ok(Math.abs(q.cents - 6) < 1, `итог ${q.cents}`); assert.equal(q.state, 'ok', '+6 — в зелёной зоне ±10');
  assert.ok(Math.abs(q.range.min - 6) < 1 && Math.abs(q.range.max - 40) < 1, JSON.stringify(q.range));
});

test('коридор: один выброс не расширяет его; новый щипок той же струны (pluck) — коридор заново', () => {
  const t = createTuneLogic({});
  sound(t, 3, 0, 600, 0); t.feed({ freq: F(3, 45), tMs: 650 }); const r = last(sound(t, 3, 700, 300, 0));
  assert.ok(r.range.max < 10, `выброс не попал: ${r.range.max}`);
  sound(t, 3, 1100, 400, (ms) => (ms < 200 ? 30 : 0)); // всплеск в том же звуке — коридор до +30
  t.pluck(1600); const r2 = last(sound(t, 3, 1600, 300, -5));
  assert.ok(r2.range.max < 0 && r2.range.min < -4, `новый звук: ${JSON.stringify(r2.range)}`);
});

test('одиночный замер чужой струны посреди звука отбрасывается; два подряд — новый звук другой струны', () => {
  const t = createTuneLogic({});
  sound(t, 2, 0, 500, 0);
  assert.equal(t.feed({ freq: F(4), tMs: 550 }), null);
  assert.equal(t.feed({ freq: F(2), tMs: 600 }).string, 2);
  t.feed({ freq: F(4), tMs: 650 }); assert.equal(t.feed({ freq: F(4), tMs: 700 }).string, 4);
});

test('«дзынь» после ✓: пока действует guard, замеры дальше 60 центов от звучащей струны отброшены, сама струна — видна', () => {
  const t = createTuneLogic({});
  sound(t, 1, 0, 1000, 0); t.guard(1900);
  assert.equal(t.feed({ freq: midiToFreq(66), tMs: 1050 }), null, 'фа-диез звона');
  assert.equal(t.feed({ freq: F(1, 4), tMs: 1100 }).string, 1);
  assert.equal(t.feed({ freq: midiToFreq(66), tMs: 1950 })?.string != null, true, 'guard кончился');
});

test('нужные струны: все с ✓ — allDone (событие один раз); ненужная струна на это не влияет', () => {
  const t = createTuneLogic({ need: [6, 5] });
  sound(t, 3, 0, 1200, 0); assert.equal(t.allDone(), false);
  sound(t, 6, 2000, 1200, 0); const rs = sound(t, 5, 4000, 1200, 0);
  assert.equal(t.allDone(), true); assert.equal(rs.filter((r) => r?.allDone).length, 1);
});

test('не струна гитары (дальше 3 полутонов от любой) — замер отброшен', () => {
  const t = createTuneLogic({});
  assert.equal(t.feed({ freq: 30, tMs: 0 }), null);
});
