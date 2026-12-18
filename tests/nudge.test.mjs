// Пальчик-подсказка: через 5 с без касаний качается над главной кнопкой экрана (app/js/ui/nudge.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, findAll } from './fixtures/fake-dom.mjs';
import { pickMain, nudgePos, createNudge } from '../app/js/ui/nudge.js';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const btn = (rect, extra = {}) => ({ hidden: false, disabled: false, parentElement: null, getBoundingClientRect: () => rect, ...extra });

test('главная кнопка: первая видимая, не выключенная и не спрятанная вместе с родителем', () => {
  const r = { left: 100, top: 600, width: 300, height: 90, right: 400, bottom: 690 };
  const hidden = btn(r, { hidden: true }), off = btn(r, { disabled: true }), inHidden = btn(r, { parentElement: { hidden: true } }), zero = btn({ left: 0, top: 0, width: 0, height: 0 }), ok = btn(r);
  assert.equal(pickMain([hidden, off, inHidden, zero, ok]), ok);
  assert.equal(pickMain([hidden]), null);
});
test('пальчик встаёт над серединой кнопки, у верхнего края — под ней', () => {
  assert.deepEqual(nudgePos({ left: 100, top: 600, width: 300, height: 90 }), { left: 250, top: 600, below: false });
  assert.deepEqual(nudgePos({ left: 100, top: 20, width: 300, height: 90 }), { left: 250, top: 110, below: true });
});
test('нет касаний idleMs — пальчик над главной кнопкой; касание прячет и заводит часы заново', async () => {
  fakeDom();
  const root = document.createElement('div'), main = document.createElement('button');
  main.setAttribute('data-main', ''); main.getBoundingClientRect = () => ({ left: 100, top: 600, width: 300, height: 90, right: 400, bottom: 690 });
  root.append(main);
  const n = createNudge({ root, idleMs: 40 });
  const finger = () => findAll(root, (e) => String(e.className).includes('nudge'))[0];
  try {
    await tick(10); assert.ok(!finger() || finger().hidden, 'рано');
    await tick(60); assert.equal(finger()?.hidden, false, 'пора подсказать');
    root.listeners.pointerdown.forEach((f) => f({})); assert.equal(finger().hidden, true, 'касание прячет');
    await tick(20); assert.equal(finger().hidden, true, 'часы заведены заново');
    main.hidden = true; await tick(60); assert.equal(finger().hidden, true, 'главной кнопки нет — пальчика нет');
  } finally { n.destroy(); }
});
test('идёт прогон (body[data-run]) — пальчик не показывается даже над видимой главной кнопкой', async () => {
  fakeDom();
  const root = document.createElement('div'), main = document.createElement('button');
  main.setAttribute('data-main', ''); main.getBoundingClientRect = () => ({ left: 100, top: 600, width: 300, height: 90 });
  root.append(main); document.body.dataset.run = '1';
  const n = createNudge({ root, idleMs: 30 });
  try { await tick(80); const f = findAll(root, (e) => String(e.className).includes('nudge'))[0]; assert.ok(!f || f.hidden, 'во время игры пальчика нет'); }
  finally { n.destroy(); delete document.body.dataset.run; }
});
