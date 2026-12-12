import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerStyle, FINGER_KEYS } from '../app/js/ui/visuals/finger-style.js';
import { legendRows, legendActive } from '../app/js/ui/visuals/finger-legend.js';
import { RIGHT_FINGERS, LEFT_FINGERS } from '../app/js/ui/visuals/geometry.js';
import { emptyState, parse } from '../app/js/store/progress.js';
import { stringColor, NOTE_COLORS } from '../app/js/core/notes.js';

test('fingerStyle: описаны все ключи p i m a 1 2 3 4 0', () => {
  assert.deepEqual([...FINGER_KEYS].map(String), ['p', 'i', 'm', 'a', '1', '2', '3', '4', '0']);
  for (const k of FINGER_KEYS) {
    const st = fingerStyle(k);
    assert.ok(st.name && st.label !== undefined && st.shape && st.hand, `ключ ${k}`);
    assert.match(st.color, /^#[0-9a-f]{6}$/i);
  }
  assert.throws(() => fingerStyle('z'));
});
test('цвет по имени пальца одинаков на обеих руках', () => {
  assert.equal(fingerStyle('i').color, fingerStyle(1).color);
  assert.equal(fingerStyle('m').color, fingerStyle(2).color);
  assert.equal(fingerStyle('a').color, fingerStyle(3).color);
  assert.equal(fingerStyle('i').name, fingerStyle('1').name);
  assert.equal(fingerStyle('i').color, '#ff6fb5');
});
test('форма различает руку; открытая струна — пустой кружок «0»', () => {
  assert.equal(fingerStyle('i').hand, 'right'); assert.equal(fingerStyle('i').shape, 'circle');
  assert.equal(fingerStyle(1).hand, 'left'); assert.equal(fingerStyle(1).shape, 'square');
  assert.equal(fingerStyle(0).shape, 'ring'); assert.equal(fingerStyle(0).label, '0');
  assert.equal(fingerStyle('p').emoji, '🐸');
});
test('цвета пальцев различимы между собой и не равны цветам струн и нот', () => {
  const own = ['p', 'i', 'm', 'a', 4].map(k => fingerStyle(k).color);
  assert.equal(new Set(own).size, 5);
  const taken = new Set([1, 2, 3, 4, 5, 6].map(stringColor).concat(Object.values(NOTE_COLORS)).map(c => c.toLowerCase()));
  for (const c of own) assert.ok(!taken.has(c.toLowerCase()), c);
});
test('geometry реэкспортирует цвета из finger-style (единый источник)', () => {
  for (const k of ['p', 'i', 'm', 'a']) assert.equal(RIGHT_FINGERS[k].color, fingerStyle(k).color);
  assert.equal(LEFT_FINGERS[4], 'Мизинец');
});
test('легенда: ряды и активные пальцы', () => {
  assert.deepEqual(legendRows(false).map(r => r.map(String)), [['p', 'i', 'm', 'a']]);
  assert.deepEqual(legendRows(true).map(r => r.map(String)), [['p', 'i', 'm', 'a'], ['1', '2', '3', '4']]);
  assert.deepEqual([...legendActive(['p', 'im'])].sort(), ['i', 'm', 'p']);
  assert.deepEqual([...legendActive([1, 'a'])].sort(), ['1', 'a']);
});
test('settings.fingerLegend: по умолчанию true, булево сохраняется, мусор → true', () => {
  assert.equal(emptyState().settings.fingerLegend, true);
  const mk = v => parse(JSON.stringify({ ...emptyState(), settings: { fingerLegend: v } })).settings.fingerLegend;
  assert.equal(mk(false), false); assert.equal(mk(true), true); assert.equal(mk('нет'), true);
});

test('настоящие русские названия пальцев (без прозвищ)', () => {
  const names = k => fingerStyle(k).name;
  assert.deepEqual(['p', 'i', 'm', 'a'].map(names), ['Большой', 'Указательный', 'Средний', 'Безымянный']);
  assert.deepEqual([1, 2, 3, 4].map(names), ['Указательный', 'Средний', 'Безымянный', 'Мизинец']);
  assert.equal(RIGHT_FINGERS.a.name, 'Безымянный');
  assert.equal(LEFT_FINGERS[1], 'Указательный');
});
