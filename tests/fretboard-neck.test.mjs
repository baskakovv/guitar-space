// Гриф: режим «только шейка» (подсказка в песне, льдина), длинная шейка, бледные метки; по умолчанию — как было.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, findAll } from './fixtures/fake-dom.mjs';

const mk = fakeDom();
globalThis.document.createElementNS = (_ns, tag) => mk(tag);
const { renderFretboard } = await import('../app/js/ui/visuals/fretboard.js');
const draw = (opts) => { const host = mk('div'); const api = renderFretboard(host, opts); return { api, svg: host.children[0] }; };
const vb = (svg) => svg.attrs.viewBox.split(' ').map(Number);
const cls = (c) => (e) => String(e.attrs?.class ?? '').split(' ').includes(c);
const marksOf = (svg) => findAll(svg, cls('fb-mark'));

test('гриф по умолчанию — как было: viewBox -16 0 1032 …, есть корпус (.fb-zone) и розетка', () => {
  const { svg } = draw({});
  assert.deepEqual(vb(svg).slice(0, 3), [-16, 0, 1032]);
  assert.equal(findAll(svg, cls('fb-zone')).length, 1);
  assert.equal(findAll(svg, (e) => e.tag === 'circle' && e.attrs.r === 93).length, 1);
});
test('гриф neckOnly: без корпуса, розетки и зоны правой руки; ширина viewBox = 168 + neckW + 24 + 16', () => {
  const { svg } = draw({ neckOnly: true, compact: true, namePill: false, neckW: 760 });
  assert.equal(vb(svg)[2], 968);
  assert.equal(findAll(svg, cls('fb-zone')).length, 0);
  assert.equal(findAll(svg, (e) => e.tag === 'circle' && e.attrs.r === 93).length, 0);
});
test('гриф neckOnly frets: 7 — семь номеров ладов, метка 1-7 нарисована', () => {
  const { api, svg } = draw({ neckOnly: true, compact: true, namePill: false, frets: 7 });
  assert.equal(findAll(svg, cls('fb-fretnum')).length, 8);
  api.setMarks([{ sf: '1-7', finger: 4 }]);
  assert.equal(marksOf(svg).length, 1);
});
test('бледная метка: класс dim и прозрачность 0.4; яркая рисуется после бледной', () => {
  const { api, svg } = draw({ neckOnly: true, compact: true, namePill: false });
  api.setMarks([{ sf: '2-3', finger: 3 }, { sf: '2-1', finger: 1, dim: true }]);
  const ms = marksOf(svg);
  assert.equal(ms.length, 2);
  assert.equal(ms[0].attrs.class, 'fb-mark dim');
  assert.equal(Number(ms[0].attrs.opacity), 0.4);
  assert.equal(ms[1].attrs.class, 'fb-mark');
});
