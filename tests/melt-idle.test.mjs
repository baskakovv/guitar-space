// Шаг melt: микрофон «ок», но нота не опознаётся — через 20 с и после трёх промахов появляется «Получилось ✓».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, findAll } from './fixtures/fake-dom.mjs';

async function setup() {
  const mk = fakeDom();
  globalThis.document.createElementNS = (_ns, tag) => mk(tag);
  globalThis.document.body.getBoundingClientRect = () => ({ width: 0, height: 0, left: 0, top: 0 });
  globalThis.requestAnimationFrame = () => 0;
  const { run, IDLE_MS } = await import('../app/js/steps/melt.js');
  const timers = [];
  const subs = new Set();
  let shown = 0, idle = 0;
  const ui = {
    alive: () => true, layout() {}, pose() {}, showDadTip() {}, onCancel() {}, setNext: async () => {}, crossfadeBg: async () => false,
    say: async () => {}, idleHint: async () => { idle++; },
    later(ms, fn) { const t = { ms, fn, on: true }; timers.push(t); return t; },
  };
  const app = {
    mic: { state: 'ok', on(type, f) { subs.add(f); return () => subs.delete(f); }, mute() {}, unmute() {}, listening() {} },
    content: { common: { meltDone: [{ id: 'x', text: 'ok' }], melt: {} } },
    audio: { synth: { chime() {}, bell() {}, pluck() {} } }, akkordiy: { talking: false }, dev: false, silent: true,
  };
  const stage = mk('div'); stage.closest = () => null;
  const step = { targets: ['1-0'], rounds: 2, label: 'string', prompt: { id: 'p', text: 'p' } };
  const p = run(stage, step, app, ui);
  for (let i = 0; i < 50 && !timers.length; i++) await new Promise((r) => setTimeout(r, 5));
  const btn = () => findAll(stage, (e) => String(e.attrs?.class ?? e.className).includes('pl-done'))[0];
  return { p, timers, subs, btn, IDLE_MS, idle: () => idle, ui };
}
const fire = (subs, freq) => subs.forEach((f) => f({ freq, tMs: 0 }));

test('melt: микрофон ок и тишина 20 с → «Получилось ✓» и подсказка', async () => {
  const t = await setup();
  assert.notEqual(t.btn().hidden, false, 'сначала кнопки нет');
  const idle = t.timers.filter((x) => x.on && x.ms === t.IDLE_MS).pop();
  assert.ok(idle, 'есть таймер простоя на 20 с');
  idle.fn(); await new Promise((r) => setTimeout(r, 5));
  assert.equal(t.btn().hidden, false, 'кнопка видна');
  assert.equal(t.idle(), 1);
});
test('melt: три неверные ноты подряд на одной льдинке → «Получилось ✓»', async () => {
  const t = await setup();
  assert.notEqual(t.btn().hidden, false);
  for (let i = 0; i < 2; i++) fire(t.subs, 196); // G3 вместо E4
  assert.notEqual(t.btn().hidden, false, 'после двух ещё нет');
  fire(t.subs, 196);
  assert.equal(t.btn().hidden, false);
});
