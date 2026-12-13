// Песенник: чистая логика экрана папы.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filterRows, sortRows, importTitle, rangeLabel, mergeSaved } from '../app/js/ui/songbook-logic.js';

const rows = [
  { id: 'a', title: 'Ёлочка', dateISO: '2026-12-10' },
  { id: 'b', title: 'Кузнечик', dateISO: '2026-12-13' },
  { id: 'c', title: 'В лесу родилась елочка', dateISO: '2026-12-11' },
];
test('filterRows: по названию, без регистра, «ё» = «е»; пустой запрос — все', () => {
  assert.deepEqual(filterRows(rows, 'ёлочка').map((r) => r.id), ['a', 'c']);
  assert.deepEqual(filterRows(rows, 'ЕЛОЧКА').map((r) => r.id), ['a', 'c']);
  assert.deepEqual(filterRows(rows, '  ').map((r) => r.id), ['a', 'b', 'c']);
  assert.deepEqual(filterRows(rows, 'кузн').map((r) => r.id), ['b']);
});
test('sortRows: новые сверху, исходный массив не меняется', () => {
  assert.deepEqual(sortRows(rows).map((r) => r.id), ['b', 'c', 'a']);
  assert.equal(rows[0].id, 'a');
});
test('importTitle: название из файла, иначе имя файла без расширения', () => {
  assert.equal(importTitle({ title: 'Песня', fileName: 'x.gp5' }), 'Песня');
  assert.equal(importTitle({ title: '  ', fileName: 'Кузнечик_tab.gp5' }), 'Кузнечик_tab');
  assert.equal(importTitle({ title: '', fileName: '' }), 'Песня');
});
test('rangeLabel: позиции с нуля → такты с единицы', () => {
  assert.equal(rangeLabel([0, 15]), 'такты 1–16');
  assert.equal(rangeLabel([4, 4]), 'такт 5');
});
test('mergeSaved: повторное сохранение той же песни не теряет полку, дату и «прочитано»', () => {
  const song = { id: 'custom:1', title: 'Т', dateISO: '2026-12-14', onShelf: false, isNew: true };
  assert.deepEqual(mergeSaved(song, null, { shelf: false }), song);
  assert.equal(mergeSaved(song, null, { shelf: true }).onShelf, true);
  const old = { id: 'custom:0', dateISO: '2026-12-01', onShelf: true, isNew: false };
  const m = mergeSaved(song, old, { shelf: false });
  assert.deepEqual([m.id, m.dateISO, m.onShelf, m.isNew], ['custom:1', '2026-12-01', true, false]);
});
