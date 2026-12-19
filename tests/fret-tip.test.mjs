// Карточка-подсказка левой руке: «глухо» и «палец соскочил?» (app/js/ui/fret-tip.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDom, textOf, findAll } from './fixtures/fake-dom.mjs';

const mk = fakeDom();
document.createElementNS = (_ns, tag) => Object.assign(mk(tag), { querySelectorAll: () => [] });
const { createFretTip, TIP_MS } = await import('../app/js/ui/fret-tip.js');
const common = JSON.parse(readFileSync('app/content/common.json', 'utf8'));

function setup(app = {}) {
  const host = mk('div'), said = [], timers = [];
  const ui = { say: async (l, pose) => { said.push([l.id, pose]); }, later: (ms, f) => timers.push({ ms, f }) };
  const tip = createFretTip(host, { app: { content: { common }, ...app }, ui });
  return { host, said, timers, tip, card: () => findAll(host, (e) => e.className === 'fret-tip')[0] };
}

test('fret-tip: show slip {finger:3} → текст про палец 3, рука подсвечивает 3, через 3 с скрыта', () => {
  const t = setup();
  assert.equal(t.card().hidden, true);
  t.tip.show('slip', { finger: 3 });
  assert.equal(t.card().hidden, false);
  assert.match(textOf(t.card()), /Палец 3 стоит на третьем ладу/);
  assert.deepEqual([t.card().dataset.kind, t.card().dataset.finger], ['slip', '3']);
  assert.equal(findAll(t.card(), (e) => e.tag === 'svg')[0]?.attrs?.viewBox, '15 15 625 420', 'рука в карточке — компактная');
  assert.deepEqual(t.said, [['C-fingers-slip3', 'explain']]);
  assert.equal(t.timers.at(-1).ms, TIP_MS); assert.equal(TIP_MS, 3000);
  t.timers.at(-1).f();
  assert.equal(t.card().hidden, true);
});
test('fret-tip: dull — реплика «Глухо», новый показ не гаснет от таймера прошлого', () => {
  const t = setup();
  t.tip.show('dull', { finger: 2 });
  assert.match(textOf(t.card()), /Глухо/); assert.equal(t.said[0][0], 'C-fingers-dull');
  t.tip.show('dull', { finger: 2 });
  t.timers[0].f(); assert.equal(t.card().hidden, false, 'старый таймер не прячет новую карточку');
  t.timers[1].f(); assert.equal(t.card().hidden, true);
});
test('fret-tip: пока Аккордий говорит — карточка есть, реплики нет; destroy убирает', () => {
  const t = setup({ akkordiy: { talking: true } });
  t.tip.show('slip', { finger: 1 });
  assert.equal(t.card().hidden, false); assert.equal(t.said.length, 0);
  t.tip.destroy(); assert.equal(t.card(), undefined);
});

test('fret-tip: quiet — карточка видна, Аккордий молчит (во время прохода песни)', () => {
  const t = setup();
  t.tip.show('dull', { finger: 1, quiet: true });
  assert.equal(t.card().hidden, false); assert.deepEqual(t.said, []);
});
