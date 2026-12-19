// Сцена песни: вид ноты по исходу и рисование (app/js/ui/scene/note-view.js, paint.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeCanvas, fakeMakeCanvas } from './fixtures/fake-canvas.mjs';
import { noteView } from '../app/js/ui/scene/note-view.js';
import { createPainter } from '../app/js/ui/scene/paint.js';
import { fingerStyle } from '../app/js/ui/visuals/finger-style.js';
import { SPACE } from '../app/js/ui/scene/theme.js';

const painter = () => createPainter({ theme: SPACE, makeCanvas: fakeMakeCanvas });
const seen = (f) => f.texts.map((t) => t.t);

test('noteView по таблице спеки', () => {
  const v = (state, ageMs = 1000) => noteView({ state, ageMs, calm: false });
  assert.deepEqual(v(null), { alpha: 1, grey: false, ring: null, badge: null, scale: 1 });
  assert.deepEqual(v('hit'), { alpha: 1, grey: false, ring: 'ok', badge: 'ok', scale: 1 });
  assert.deepEqual(v('wrong'), { alpha: 0.6, grey: false, ring: 'no', badge: 'no', scale: 1 });
  assert.deepEqual(v('miss'), { alpha: 0.32, grey: true, ring: null, badge: null, scale: 1 });
});
test('noteView: смена мягкая, без скачков больше 10 %; «уменьшить движение» — сразу итог', () => {
  const s = noteView({ state: 'hit', ageMs: 130, calm: false }).scale;
  assert.ok(s > 1.05 && s <= 1.1 + 1e-9, String(s));
  const fading = noteView({ state: 'miss', ageMs: 60, calm: false }).alpha;
  assert.ok(fading > 0.32 && fading < 1);
  assert.deepEqual(noteView({ state: 'hit', ageMs: 130, calm: true }), noteView({ state: 'hit', ageMs: 1000, calm: false }));
  assert.equal(noteView({ state: 'miss', ageMs: 0, calm: true }).alpha, 0.32);
});
test('нота с любым исходом сохраняет номер лада; пропущенная бледная', () => {
  for (const state of [null, 'hit', 'wrong', 'miss']) {
    const f = fakeCanvas();
    painter().note(f.ctx, { x: 50, y: 50, r: 30, col: '#ff9f1c', text: '3', view: noteView({ state, ageMs: 1000, calm: false }) });
    const num = f.texts.find((t) => t.t === '3');
    assert.ok(num, `нет номера при ${state}`);
    assert.ok(Math.abs(num.alpha - ({ miss: 0.32, wrong: 0.6 }[state] ?? 1)) < 1e-9, `${state}: ${num.alpha}`);
  }
});
test('буква пальца правой руки — только если её дали', () => {
  const f = fakeCanvas(), p = painter(), base = { x: 50, y: 50, r: 30, col: '#ff9f1c', text: '3', view: noteView({ state: null, ageMs: 0 }) };
  p.note(f.ctx, base); assert.deepEqual(seen(f), ['3']);
  p.note(f.ctx, { ...base, finger: 'i' }); assert.deepEqual(seen(f), ['3', '3', 'i']);
});
test('гриф: номера ладов 1…12; метка 12-го лада и открытой струны внутри грифа; ряды струн не выходят за край', () => {
  const f = fakeCanvas(), box = { x: 16, y: 34, w: 768, h: 208 };
  const pos = painter().neck(f.ctx, box, { frets: 12, sprite: { key: 'song', w: 768, h: 208 } });
  for (let n = 1; n <= 12; n++) assert.ok(seen(f).includes(String(n)), `лад ${n}`);
  for (const [s, fr] of [[1, 12], [6, 12], [1, 0], [6, 0], [3, 7]]) {
    const p = pos(s, fr);
    assert.ok(p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h, `${s}-${fr}: ${JSON.stringify(p)}`);
  }
  assert.ok(pos(1, 0).x < pos(1, 1).x && pos(1, 1).x < pos(1, 2).x && pos(1, 3).y < pos(2, 3).y);
});
test('метка грифа: палец и название; у аккорда названий нет; у 12-го лада плашка переходит влево, а не за край', () => {
  const f = fakeCanvas(), p = painter();
  p.mark(f.ctx, { x: 60, y: 50 }, { r: 20, col: '#3a6df0', text: '2', name: 'ля', maxX: 400 });
  assert.deepEqual(seen(f), ['2', 'ля']);
  assert.ok(f.texts[1].x > 60);
  p.mark(f.ctx, { x: 390, y: 50 }, { r: 20, col: '#3a6df0', text: '4', name: 'соль', maxX: 400 });
  assert.ok(f.texts.at(-1).x < 390, 'плашка слева от метки');
  const g = fakeCanvas(); p.mark(g.ctx, { x: 60, y: 50 }, { r: 20, col: '#3a6df0', text: '2' });
  assert.deepEqual(seen(g), ['2']);
});
test('метка грифа с пальцем: камень цвета пальца, кольцо цвета ноты, без пальца — как было', () => {
  const made = [], p = createPainter({ theme: SPACE, makeCanvas: (w, h) => { const c = fakeCanvas(w, h); made.push(c); return { canvas: c.canvas, ctx: c.ctx }; } });
  const f = fakeCanvas(), note = '#3a6df0';
  p.mark(f.ctx, { x: 60, y: 50 }, { r: 20, col: note, text: '3', finger: 3 });
  assert.deepEqual(seen(f), ['3']);
  const calls = made.flatMap((c) => c.calls);
  assert.ok(calls.includes(`stop:${fingerStyle(3).color}`), 'заливка — цвет пальца'); assert.ok(calls.includes(`stroke:${note}`), 'кольцо — цвет ноты');
  made.length = 0; p.mark(f.ctx, { x: 60, y: 50 }, { r: 20, col: note, text: '3' });
  const plain = made.flatMap((c) => c.calls); assert.ok(plain.includes(`stop:${note}`)); assert.ok(!plain.includes(`stroke:${note}`));
});
test('аккорд: имя — если известно; стрелка — только когда направление удара есть в данных', () => {
  const f = fakeCanvas(), p = painter();
  p.chord(f.ctx, { x: 100, ys: [10, 110], r: 16, name: 'C', nameY: 5, arrowY: 130, state: null });
  assert.deepEqual(seen(f), ['C']);
  const before = f.calls.filter((c) => c === 'scale' || c === 'translate').length;
  p.chord(f.ctx, { x: 100, ys: [10, 110], r: 16, arrowY: 130, up: true, state: null });
  assert.ok(f.calls.filter((c) => c === 'scale' || c === 'translate').length > before, 'стрелка нарисована');
});
test('кэш: одинаковые кружки рисуются из одной картинки, reset чистит', () => {
  let made = 0;
  const p = createPainter({ theme: SPACE, makeCanvas: (w, h) => { made++; return fakeMakeCanvas(w, h); } });
  const f = fakeCanvas(), n = { x: 5, y: 5, r: 30, col: '#ff9f1c', text: '3', view: noteView({ state: null, ageMs: 0 }) };
  for (let i = 0; i < 50; i++) p.note(f.ctx, { ...n, x: i, r: 30 + (i % 3) * 0.1 });
  assert.equal(made, 1);
  p.reset(); p.note(f.ctx, n); assert.equal(made, 2);
});
test('цвета сцены — только в theme.js', () => {
  for (const file of ['paint', 'layout', 'logic', 'note-view']) {
    const src = readFileSync(`app/js/ui/scene/${file}.js`, 'utf8').replace(/#(fff|ffffff|000)\b/gi, '');
    assert.doesNotMatch(src, /#[0-9a-f]{6}\b|rgba\(/i, file);
  }
});
