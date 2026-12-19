import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDullWatch, slipOf } from '../app/js/core/fret-watch.js';

const F = 20;
/** Кадры с шагом 20 мс: от from до to (не включая) нота midi (или null — высоты нет). Возвращает ответы сторожа. */
function feed(w, from, to, midi) {
  const out = [];
  for (let t = from; t < to; t += F) { const r = w.note(midi, t); if (r) out.push([t, r]); }
  return out;
}

test('ладовая нота звучит 150 мс и пропадает → dull', () => {
  const w = createDullWatch();
  w.pluck(0, true);
  assert.deepEqual(feed(w, 0, 160, 60), []);
  const got = feed(w, 160, 400, null);
  assert.equal(got.length, 1);
  assert.equal(got[0][1], 'dull');
});

test('ладовая нота звучит 600 мс → не глухо', () => {
  const w = createDullWatch();
  w.pluck(0, true);
  assert.deepEqual([...feed(w, 0, 600, 60), ...feed(w, 600, 1000, null)], []);
});

test('после щипка 300 мс без высоты → dull', () => {
  const w = createDullWatch();
  w.pluck(0, true);
  const got = feed(w, 0, 400, null);
  assert.equal(got.length, 1);
  assert.ok(got[0][0] >= 300);
});

test('следующий щипок через 180 мс — не глухо (быстрая игра)', () => {
  const w = createDullWatch();
  w.pluck(0, true);
  const a = feed(w, 0, 160, 60);
  const b = feed(w, 160, 180, null);
  w.pluck(180, true);
  assert.deepEqual([...a, ...b, ...feed(w, 180, 800, 62), ...feed(w, 800, 1100, null)], []);
});

test('открытая струна не оценивается', () => {
  const w = createDullWatch();
  w.pluck(0, false);
  assert.deepEqual([...feed(w, 0, 100, 59), ...feed(w, 100, 600, null)], []);
});

test('второй dull раньше 20 с молчит, после 20 с — снова', () => {
  const w = createDullWatch();
  w.pluck(0, true); assert.equal(feed(w, 0, 400, null).length, 1);
  w.pluck(5000, true); assert.equal(feed(w, 5000, 5400, null).length, 0);
  w.pluck(21000, true); assert.equal(feed(w, 21000, 21400, null).length, 1);
});

test('slipOf: ждали 2-1, услышали 59 → {finger:1, fret:1, string:2}; услышали 60 → null; ждали 1-0 → null', () => {
  assert.deepEqual(slipOf('2-1', 59), { finger: 1, fret: 1, string: 2 });
  assert.equal(slipOf('2-1', 60), null);
  assert.equal(slipOf('1-0', 64), null);
});

test('slipOf: ждали 1-3 (палец 3), услышали открытую ми 64 → палец 3; ждали 1-5 → палец 4', () => {
  assert.equal(slipOf('1-3', 64).finger, 3);
  assert.equal(slipOf('1-5', 64).finger, 4);
  assert.equal(slipOf('1-3', null), null);
});
