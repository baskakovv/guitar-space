// Льдина: крупный гриф — виден во всех раундах, если среди целей есть нота с ладом (у открытой — метка у порожка).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, findAll } from './fixtures/fake-dom.mjs';

async function setup({ targets, rounds = 2 }) {
  const mk = fakeDom();
  const mkBox = (tag) => { const e = mk(tag); e.getBoundingClientRect ??= () => ({ width: 0, height: 0, left: 0, top: 0 }); return e; };
  globalThis.document.createElementNS = (_ns, tag) => mkBox(tag);
  const baseCreate = globalThis.document.createElement.bind(globalThis.document);
  globalThis.document.createElement = (tag) => { const e = baseCreate(tag); e.getBoundingClientRect ??= () => ({ width: 0, height: 0, left: 0, top: 0 }); return e; };
  globalThis.document.body.getBoundingClientRect = () => ({ width: 0, height: 0, left: 0, top: 0 });
  globalThis.requestAnimationFrame = () => 0;
  const { run } = await import('../app/js/steps/melt.js');
  const timers = [];
  const subs = new Set();
  const ui = {
    alive: () => true, layout() {}, pose() {}, showDadTip() {}, onCancel() {}, setNext: async () => {}, crossfadeBg: async () => false,
    say: async () => {}, idleHint: async () => {}, onExplain() {},
    later(ms, fn) { const t = { ms, fn, on: true }; timers.push(t); return t; },
  };
  const app = {
    mic: { state: 'ok', on(type, f) { subs.add(f); return () => subs.delete(f); }, mute() {}, unmute() {}, listening() {} },
    content: { common: { meltDone: [{ id: 'x', text: 'ok' }], melt: {} } },
    audio: { synth: { chime() {}, bell() {}, pluck() {} } }, akkordiy: { talking: false }, dev: false, silent: true,
  };
  const stage = mk('div'); stage.closest = () => null;
  run(stage, { targets, rounds, label: 'string', prompt: { id: 'p', text: 'p' } }, app, ui);
  for (let i = 0; i < 50 && !timers.length; i++) await new Promise((r) => setTimeout(r, 5));
  const has = (c) => (e) => String(e.attrs?.class ?? e.className).split(' ').includes(c);
  const fbHost = () => findAll(stage, has('mt-fb'))[0];
  const label = () => findAll(stage, has('mt-floe-label'))[0]?.textContent;
  return { timers, subs, fbHost, label, has };
}
const isHidden = (b) => (b.hidden !== undefined ? b.hidden : b.attrs?.hidden === '') === true;
const FREQ = { 1: 329.63, 2: 261.63 }; // label 'string': «1» — цель 1-0 (ми), «2» — 2-1 (до)

test('льдина: есть цель с ладом → гриф виден и на открытой струне (метка у порожка)', async () => {
  const t = await setup({ targets: ['1-0', '2-1'], rounds: 2 });
  const seen = [];
  for (let r = 0; r < 2; r++) {
    const fb = t.fbHost();
    seen.push(t.label());
    assert.equal(isHidden(fb), false, `раунд ${r + 1} (струна ${t.label()}): гриф виден`);
    assert.equal(findAll(fb, t.has('fb-mark')).length, 1, 'одна метка');
    t.subs.forEach((f) => f({ freq: FREQ[t.label()], tMs: 0 }));
    t.timers.filter((x) => x.ms === 760 && x.on).forEach((x) => { x.on = false; x.fn(); });
  }
  assert.deepEqual([...seen].sort(), ['1', '2'], 'были обе цели');
});
test('льдина З2: все цели открытые → грифа нет', async () => {
  const t = await setup({ targets: ['1-0', '3-0'], rounds: 2 });
  assert.equal(isHidden(t.fbHost()), true);
});
import { meltMarks as mm, meltLeftFinger as mf, meltFrets, meltBoard } from '../app/js/steps/melt-logic.js';
test('ля на пятом ладу: гриф дорисован до пятого лада, палец — мизинец', () => {
  assert.equal(meltFrets(['1-1', '1-3', '1-5']), 5); assert.equal(meltFrets(['1-0', '2-3']), 4);
  assert.equal(mf('1-5'), 4); assert.deepEqual(mm('1-5'), [{ sf: '1-5', finger: 4 }]);
});
test('заправка всегда рисует гриф: после двух ошибок подсказке нужно место', () => { assert.equal(meltBoard(['1-0', '2-0'], 'fade'), true); assert.equal(meltBoard(['1-0', '2-0']), false); });
