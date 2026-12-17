// Картинка оживает от верных нот, Аккордий встаёт на сцену (app/js/ui/scene/backdrop.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fakeDom, findAll } from './fixtures/fake-dom.mjs';
import { createBackdrop, placeAkkordiy } from '../app/js/ui/scene/backdrop.js';

const screen = (bg) => { fakeDom(); const el = document.createElement('section'); if (bg) el.style.backgroundImage = `url("assets/bg/${bg}")`; el.append(document.createElement('div')); return el; };
const by = (el, c) => findAll(el, (e) => String(e.className).split(' ').includes(c));

test('зима: первым слоем — оттаявшая картинка, проступает по теплу', () => {
  const el = screen('winter.webp'), b = createBackdrop(el), layer = by(el, 'sc-thaw')[0];
  assert.equal(el.children[0], layer); assert.match(layer.style.backgroundImage, /winter-thawed\.webp/); assert.equal(layer.style.opacity, '0');
  assert.ok(existsSync('app/assets/bg/winter-thawed.webp'));
  b.warm(0.5); assert.equal(layer.style.opacity, '0.5'); b.warm(0); assert.equal(layer.style.opacity, '0', 'новый прогон — снова зима');
  b.warm(7); assert.equal(layer.style.opacity, '1'); b.destroy(); assert.equal(by(el, 'sc-thaw').length, 0);
});
test('после «Льдины» планета уже оттаяла: второго слоя нет, warm и destroy безвредны', () => {
  const el = screen('winter.webp'), kept = document.createElement('div'); kept.className = 'lp-bg-fade'; el.prepend(kept);
  const b = createBackdrop(el); b.warm(1); b.destroy();
  assert.equal(el.children.length, 2); assert.equal(el.children[0], kept);
});
test('космодром и кабина: 14 огоньков загораются по одному', () => {
  for (const bg of ['cosmodrome.webp', null]) {
    const el = screen(bg), b = createBackdrop(el), dots = by(el, 'sc-spark'), lit = () => dots.filter((d) => d.dataset.on === '1').length;
    assert.equal(dots.length, 14); assert.equal(lit(), 0); b.warm(0.5); assert.equal(lit(), 7); b.warm(1); assert.equal(lit(), 14); b.warm(0); assert.equal(lit(), 0);
    b.destroy(); assert.equal(by(el, 'sc-spark').length, 0);
  }
});
test('нет экрана (шаг вне плеера) — тихо', () => { const b = createBackdrop(null); b.warm(1); b.destroy(); });
test('Аккордий: место в координатах окна; null — всё как было', () => {
  fakeDom(); const body = document.body;
  placeAkkordiy({ x: 1052, y: 29, h: 223 }, { left: 0, top: 90 });
  assert.equal(body.dataset.scene, 'song'); assert.deepEqual([body.style['--akk-x'], body.style['--akk-y'], body.style['--akk-h']], ['1052px', '119px', '223px']);
  placeAkkordiy(null); assert.equal(body.dataset.scene, undefined); assert.deepEqual([body.style['--akk-x'], body.style['--akk-y'], body.style['--akk-h']], [undefined, undefined, undefined]);
});
