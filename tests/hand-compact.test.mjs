// Компактная левая рука (мини-рука в песне): только ладонь и пальцы 1–4 с номерами, без подписей и мини-грифа;
// подсказка гасит чужие пальцы — в 130–150 px рамку одну не разглядеть.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, textOf, findAll } from './fixtures/fake-dom.mjs';

const mk = fakeDom();
document.createElementNS = (_ns, tag) => Object.assign(mk(tag), { querySelectorAll: () => [] });
const { renderHand } = await import('../app/js/ui/visuals/hand.js');
const svgOf = (el) => findAll(el, (e) => e.tag === 'svg')[0];
const bodies = (el) => Object.fromEntries(findAll(el, (e) => e.attrs?.class === 'vz-fbody').map((g) => [g.attrs['data-finger'], g.attrs.opacity ?? '1']));

test('рука compact: рамка обрезана по руке, нет имён пальцев и мини-грифа; номера 1–4 есть', () => {
  const full = mk('div'), small = mk('div');
  renderHand(full, { hand: 'left' }); renderHand(small, { hand: 'left', compact: true });
  assert.equal(svgOf(full).attrs.viewBox, '0 0 1000 460');
  assert.equal(svgOf(small).attrs.viewBox, '15 15 625 420');
  assert.match(textOf(full), /Указательный/); assert.doesNotMatch(textOf(small), /Указательный|Средний|Безымянный|Мизинец/);
  assert.ok(findAll(small, (e) => e.tag === 'text').map(textOf).join('').includes('1234'), 'номера пальцев остались');
  const wood = (el) => findAll(el, (e) => e.attrs?.fill === '#4a2812').length;
  assert.equal(wood(full), 1); assert.equal(wood(small), 0, 'мини-грифа нет');
});

test('рука compact: setHighlight(3) гасит пальцы 1, 2, 4; null — все снова яркие', () => {
  const el = mk('div'); const hand = renderHand(el, { hand: 'left', compact: true });
  assert.deepEqual(bodies(el), { 1: '1', 2: '1', 3: '1', 4: '1' });
  hand.setHighlight('3'); assert.deepEqual(bodies(el), { 1: '0.3', 2: '0.3', 3: '1', 4: '0.3' });
  hand.setHighlight(null); assert.deepEqual(bodies(el), { 1: '1', 2: '1', 3: '1', 4: '1' });
});

test('рука без compact: подсказка не гасит пальцы (как раньше, викторина и шпаргалка)', () => {
  const el = mk('div'); const hand = renderHand(el, { hand: 'left' });
  hand.setHighlight('2'); assert.deepEqual(bodies(el), { 1: '1', 2: '1', 3: '1', 4: '1' });
});
