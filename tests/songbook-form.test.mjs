// Песенник: порядок тактов (повторы, вольты), секции и кусок по умолчанию.
import test from 'node:test';
import assert from 'node:assert/strict';
import { playOrder, sections, defaultRange } from '../app/js/songbook/form.js';

const mb = (o = {}) => ({ num: 4, den: 4, lengthQ: 4, repeatStart: false, repeatCount: 0, voltas: 0, section: null, anacrusis: false, ...o });
const bars = (n, patch = {}) => Array.from({ length: n }, (_, i) => mb(patch[i]));

test('playOrder: без повторов — по порядку', () => {
  assert.deepEqual(playOrder(bars(3)), [0, 1, 2]);
});
test('playOrder: |: 0 1 :| ×2', () => {
  assert.deepEqual(playOrder(bars(2, { 0: { repeatStart: true }, 1: { repeatCount: 2 } })), [0, 1, 0, 1]);
});
test('playOrder: повтор без знака начала — от начала песни; после повтора — дальше', () => {
  assert.deepEqual(playOrder(bars(4, { 1: { repeatCount: 2 } })), [0, 1, 0, 1, 2, 3]);
});
test('playOrder: вольты — 1-я на первом проходе, 2-я на втором', () => {
  const b = bars(4, { 0: { repeatStart: true }, 2: { voltas: 1, repeatCount: 2 }, 3: { voltas: 2 } });
  assert.deepEqual(playOrder(b), [0, 1, 2, 0, 1, 3]);
});
test('playOrder: два повтора подряд и хвост', () => {
  const b = bars(5, { 0: { repeatStart: true }, 1: { repeatCount: 2 }, 2: { repeatStart: true }, 3: { repeatCount: 2 } });
  assert.deepEqual(playOrder(b), [0, 1, 0, 1, 2, 3, 2, 3, 4]);
});
test('playOrder: защита от зацикливания — не больше 4096 тактов', () => {
  assert.ok(playOrder(bars(3, { 2: { repeatCount: 100000 } })).length <= 4096);
});
test('sections: позиции маркеров в порядке исполнения', () => {
  const model = { masterBars: bars(40, { 0: { section: 'Песня 1' }, 20: { section: 'Песня 2' } }) };
  const order = playOrder(model.masterBars);
  assert.deepEqual(sections(model, order), [{ name: 'Песня 1', from: 0, to: 19 }, { name: 'Песня 2', from: 20, to: 39 }]);
  assert.deepEqual(sections({ masterBars: bars(3) }, [0, 1, 2]), []);
});
test('defaultRange: до 32 тактов — вся песня, даже с секциями', () => {
  const model = { masterBars: bars(20, { 0: { section: 'Вступление' }, 4: { section: 'Куплет' } }) };
  assert.deepEqual(defaultRange(model, playOrder(model.masterBars)), [0, 19]);
});
test('defaultRange: длиннее 32 — первые 16; секция на 9–16-м такте обрезает кусок перед собой', () => {
  const plain = { masterBars: bars(40) };
  assert.deepEqual(defaultRange(plain, playOrder(plain.masterBars)), [0, 15]);
  const far = { masterBars: bars(40, { 0: { section: 'Песня 1' }, 20: { section: 'Песня 2' } }) };
  assert.deepEqual(defaultRange(far, playOrder(far.masterBars)), [0, 15]);
  const near = { masterBars: bars(40, { 0: { section: 'Песня 1' }, 12: { section: 'Песня 2' } }) };
  assert.deepEqual(defaultRange(near, playOrder(near.masterBars)), [0, 11]);
  const intro = { masterBars: bars(40, { 0: { section: 'Вступление' }, 4: { section: 'Куплет' } }) };
  assert.deepEqual(defaultRange(intro, playOrder(intro.masterBars)), [0, 15]);
});
test('defaultRange: с дорожкой — кусок начинается с первого такта, где у неё есть ноты', () => {
  const m = { masterBars: bars(40), tracks: [{ notes: [{ bar: 24 }, { bar: 30 }] }] };
  assert.deepEqual(defaultRange(m, playOrder(m.masterBars), 0), [24, 39]);
  const long = { masterBars: bars(80), tracks: [{ notes: [{ bar: 10 }] }] };
  assert.deepEqual(defaultRange(long, playOrder(long.masterBars), 0), [10, 25]);
  assert.deepEqual(defaultRange(long, playOrder(long.masterBars)), [0, 15]);
});
