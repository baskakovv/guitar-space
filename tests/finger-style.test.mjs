import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerStyle, FINGER_KEYS } from '../app/js/ui/visuals/finger-style.js';
import { legendRows, legendActive, legendState, createFingerLegend } from '../app/js/ui/visuals/finger-legend.js';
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

// --- Fix round 1 ---
const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const dist = (a, b) => Math.hypot(...[1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
test('цвета пальцев: контраст с тёмными чернилами ≥7:1, p заметно отличается от F и от m', () => {
  for (const k of ['p', 'i', 'm', 'a', 4]) assert.ok(contrast(fingerStyle(k).color, '#0b1030') >= 7, `контраст ${k}`);
  assert.ok(dist(fingerStyle('p').color, NOTE_COLORS.F) >= 60, 'p далеко от зелёного F');
  assert.ok(dist(fingerStyle('p').color, fingerStyle('m').color) >= 60, 'p далеко от бирюзового m');
});
test('legendState: текущий яркий, упражнения обычные, лишние приглушены, играет один', () => {
  const st = legendState(['p', 'i', 'm', 'a'], { current: 'i', used: ['i', 'm'], playing: 'i' });
  assert.deepEqual([...st].map(([k, v]) => `${k}:${v.level}${v.play ? '!' : ''}`), ['p:dim', 'i:cur!', 'm:used', 'a:dim']);
  const none = legendState(['p', 'i'], { used: 'p' });
  assert.equal(none.get('p').level, 'used'); assert.equal(none.get('i').level, 'dim');
});

// минимальная подделка DOM: проверяем классы чипов и клик → onExplain(key)
function fakeDom() {
  const mk = tag => {
    const cl = new Set();
    const e = { tag, children: [], dataset: {}, style: { setProperty() {} }, listeners: {}, className: '', textContent: '',
      classList: { toggle: (c, on) => (on ? cl.add(c) : cl.delete(c)), has: c => cl.has(c) },
      append(...k) { e.children.push(...k); }, replaceChildren(...k) { e.children = k; }, remove() {}, setAttribute() {},
      addEventListener(t, f) { e.listeners[t] = f; } };
    return e;
  };
  globalThis.document = { createElement: mk };
  return mk;
}
test('createFingerLegend: классы on/used/dim/play и клик → onExplain(key)', () => {
  const mk = fakeDom();
  const host = mk('div'); const asked = [];
  const lg = createFingerLegend(host, { onExplain: k => asked.push(k), active: ['i', 'm', 'a'] });
  const chips = Object.fromEntries(lg.el.children[0].children.map(b => [b.dataset.key, b]));
  assert.deepEqual(Object.keys(chips), ['p', 'i', 'm', 'a']);
  assert.ok(chips.p.classList.has('dim') && chips.i.classList.has('used') && !chips.i.classList.has('on'));
  lg.setActive('m'); lg.setPlaying('m');
  assert.ok(chips.m.classList.has('on') && chips.m.classList.has('play'));
  assert.ok(chips.i.classList.has('used') && !chips.i.classList.has('on') && !chips.i.classList.has('play'));
  lg.setPlaying(null); assert.ok(!chips.m.classList.has('play'));
  chips.a.listeners.click(); chips.p.listeners.click();
  assert.deepEqual(asked, ['a', 'p']);
  delete globalThis.document;
});
