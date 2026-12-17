// Кепка на Аккордии: едет за позой, снимается, не ломает кота при сбое рисунка (app/js/ui/akkordiy.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, findAll } from './fixtures/fake-dom.mjs';

async function make() {
  fakeDom(); globalThis.Image = class { set src(v) { this.s = v; } };
  const { createAkkordiy, POSES, CAP_AT } = await import('../app/js/ui/akkordiy.js'); const el = document.createElement('div');
  const akk = createAkkordiy(el, { onSpeaking() {}, say: async () => {} }); return { el, akk, POSES, CAP_AT, cap: () => findAll(el, (e) => e.className === 'akk-cap')[0] };
}
test('без кепки рисунка нет; надели — есть; сняли — снова нет', async () => {
  const t = await make(); assert.equal(t.cap().hidden, true); t.akk.wear('cap-red'); assert.equal(t.cap().hidden, false); assert.match(t.cap().src, /caps\/cap-red\.webp$/); t.akk.wear(null); assert.equal(t.cap().hidden, true);
});
test('место кепки есть для каждой позы и меняется вместе с ней', async () => {
  const t = await make(); t.akk.wear('cap-snow'); const seen = new Set(); for (const p of t.POSES) { assert.ok(t.CAP_AT[p], p); t.akk.pose(p); seen.add([t.cap().style.left, t.cap().style.width, t.cap().style.transform].join()); } assert.equal(seen.size, t.POSES.length);
});
test('рисунок кепки не загрузился — кот без кепки; следующая кепка пробуется снова', async () => {
  const t = await make(); t.akk.wear('cap-red'); t.cap().listeners.error.forEach((f) => f()); assert.equal(t.cap().hidden, true); t.akk.wear('cap-green'); assert.equal(t.cap().hidden, false);
});
