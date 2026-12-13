// Подсказка грифа над дорожкой: какие ноты показывать и когда перерисовывать.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hintTargets, hintAt, hintKey, hintFrets } from '../app/js/ui/visuals/fret-hint-logic.js';

const ev = (beat, sf, durBeats = 1, extra = {}) => ({ beat, durBeats, sf: [].concat(sf), ...extra });
const E = [ev(4, '1-0'), ev(5, '2-1'), ev(6, '2-1'), ev(7, '1-0'), ev(8, '2-3'), ev(9, ['3-2', '2-1', '1-0'])];
const sfs = (h) => h?.marks.map((m) => m.sf) ?? null;

test('подсказка: пока звучит открытая — ярко ближайшая нота с ладом, бледно следующая другая', () => {
  const t = hintTargets(E, 4.2);
  assert.deepEqual([t.now.idx, sfs(t.now), t.next.idx, sfs(t.next)], [1, ['2-1'], 4, ['2-3']]);
  assert.deepEqual(t.now.marks[0], { sf: '2-1', finger: 1 });
});
test('подсказка: нота «прошла» через min(длительность, 0.5) доли', () => {
  assert.equal(hintTargets(E, 5.49).now.idx, 1);
  assert.equal(hintTargets(E, 5.5).now.idx, 2);
});
test('подсказка: аккорд — метки только у прижатых струн', () => {
  assert.deepEqual(sfs(hintTargets(E, 8.6).now), ['3-2', '2-1']);
  assert.equal(hintTargets(E, 8.6).next, null);
});
test('подсказка: впереди ладов нет → пусто', () => {
  assert.deepEqual(hintTargets(E, 9.6), { now: null, next: null });
});
test('подсказка: палец — как у дорожки, своё значение события главнее', () => {
  assert.equal(hintTargets([ev(0, '1-5')], 0).now.marks[0].finger, 4);
  assert.equal(hintTargets([ev(0, '2-3', 1, { leftFinger: 4 })], 0).now.marks[0].finger, 4);
});
test('подсказка «Жду»: от ожидаемой ноты; открытая — ближайшая ладовая после неё', () => {
  assert.deepEqual([hintAt(E, 3).now.idx, hintAt(E, 3).next.idx], [4, 5]);
  assert.equal(hintAt(E, 1).now.idx, 1);
});
test('подсказка: ключ не зависит от повтора той же ноты', () => {
  assert.equal(hintKey(hintTargets(E, 4.2)), hintKey({ now: { idx: 2, marks: [{ sf: '2-1', finger: 1 }] }, next: { idx: 4, marks: [{ sf: '2-3', finger: 3 }] } }));
  assert.notEqual(hintKey(hintTargets(E, 4.2)), hintKey(hintTargets(E, 7.6)));
});
test('hintFrets: открытые — 0; лады до 5 — 5; песенник с 7-м ладом — 7; паузы и аккорды учтены', () => {
  const song = (lv) => ({ bars: { green: [[{ sf: '1-0', d: 2 }, { rest: true, d: 2 }]], yellow: [[{ sf: ['2-1', '1-0'], d: 4 }]], red: [[{ sf: '1-7', d: 4 }]], ...lv } });
  assert.deepEqual([hintFrets(song(), 'green'), hintFrets(song(), 'yellow'), hintFrets(song(), 'red')], [0, 5, 7]);
});

// --- компонент ---
const fakeRender = () => {
  const calls = [];
  const render = (_el, opts) => ({ opts, setMarks: (m) => calls.push(m), destroy() {} });
  return { calls, render };
};
const fakeEl = () => { const c = new Set(); return { classList: { add: (x) => c.add(x), remove: (x) => c.delete(x), toggle: (x, on) => (on ? c.add(x) : c.delete(x)), contains: (x) => c.has(x) }, _c: c }; };

test('createFretHint: 600 кадров по Ёлочке-подобным событиям → setMarks не чаще смен ключа', async () => {
  const { createFretHint } = await import('../app/js/ui/visuals/fret-hint.js');
  const { calls, render } = fakeRender();
  const h = createFretHint(fakeEl(), { events: E, frets: 5 }, render);
  let changes = 0, last = null;
  for (let b = -1; b < 11; b += 0.02) { h.update(b); const k = hintKey(hintTargets(E, b)); if (k !== last) { changes++; last = k; } }
  assert.ok(calls.length <= changes, `${calls.length} > ${changes}`);
  assert.ok(changes <= 6);
});
test('createFretHint: бледные метки идут первыми и с dim, яркие — следом', async () => {
  const { createFretHint } = await import('../app/js/ui/visuals/fret-hint.js');
  const { calls, render } = fakeRender();
  const h = createFretHint(fakeEl(), { events: E, frets: 5 }, render);
  h.update(4.2);
  assert.deepEqual(calls.at(-1), [{ sf: '2-3', finger: 3, dim: true }, { sf: '2-1', finger: 1 }]);
});
test('createFretHint: впереди пусто → класс fh-off; снова есть → класс снят', async () => {
  const { createFretHint } = await import('../app/js/ui/visuals/fret-hint.js');
  const { render } = fakeRender();
  const el = fakeEl();
  const h = createFretHint(el, { events: E, frets: 5 }, render);
  h.update(9.6);
  assert.ok(el.classList.contains('fh-off'));
  h.update(4.2);
  assert.ok(!el.classList.contains('fh-off'));
});
test('createFretHint «Жду»: wait(idx) не меняет метки, пока idx тот же; после попадания — следующая', async () => {
  const { createFretHint } = await import('../app/js/ui/visuals/fret-hint.js');
  const { calls, render } = fakeRender();
  const h = createFretHint(fakeEl(), { events: E, frets: 5 }, render);
  h.wait(3);
  const n = calls.length;
  h.wait(3);
  assert.equal(calls.length, n);
  h.wait(5);
  assert.deepEqual(calls.at(-1).filter((m) => !m.dim).map((m) => m.sf), ['3-2', '2-1']);
});

test('финал: смена меток — мягкое проявление слоя меток (около 150 мс), первый показ без анимации', async () => {
  const { createFretHint } = await import('../app/js/ui/visuals/fret-hint.js');
  const anims = [];
  const layer = { animate: (kf, o) => { anims.push(o.duration); return {}; } };
  const render = () => ({ el: { querySelector: (q) => (q === '.fb-marks' ? layer : null) }, setMarks() {}, destroy() {} });
  const h = createFretHint(fakeEl(), { events: E, frets: 5 }, render);
  h.update(-1);
  assert.equal(anims.length, 0, 'первый показ — без анимации');
  h.update(5.6); // та же нота до (повтор) — ничего не меняется
  assert.equal(anims.length, 0);
  h.update(6.6); // теперь ярко ре
  assert.equal(anims.length, 1);
  assert.ok(anims[0] >= 100 && anims[0] <= 200);
});
