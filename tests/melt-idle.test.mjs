// Шаг melt: микрофон «ок», но нота не опознаётся — через 20 с и после трёх промахов появляется «Получилось ✓».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, findAll } from './fixtures/fake-dom.mjs';

async function setup({ targets = ['1-0'], rounds = 2, label = 'string' } = {}) {
  const mk = fakeDom();
  const mkBox = (tag) => { const e = mk(tag); e.getBoundingClientRect ??= () => ({ width: 0, height: 0, left: 0, top: 0 }); return e; };
  globalThis.document.createElementNS = (_ns, tag) => mkBox(tag);
  const baseCreate = globalThis.document.createElement.bind(globalThis.document);
  globalThis.document.createElement = (tag) => { const e = baseCreate(tag); e.getBoundingClientRect ??= () => ({ width: 0, height: 0, left: 0, top: 0 }); return e; };
  globalThis.document.body.getBoundingClientRect = () => ({ width: 0, height: 0, left: 0, top: 0 });
  globalThis.requestAnimationFrame = () => 0;
  const { run, IDLE_MS } = await import('../app/js/steps/melt.js');
  const timers = [];
  const subs = new Set();
  let shown = 0, idle = 0, explain = null;
  const ui = {
    alive: () => true, layout() {}, pose() {}, showDadTip() {}, onCancel() {}, setNext: async () => {}, crossfadeBg: async () => false,
    say: async () => {}, idleHint: async () => { idle++; },
    onExplain(h) { explain = h; },
    later(ms, fn) { const t = { ms, fn, on: true }; timers.push(t); return t; },
  };
  const app = {
    mic: { state: 'ok', on(type, f) { subs.add(f); return () => subs.delete(f); }, mute() {}, unmute() {}, listening() {} },
    content: { common: { meltDone: [{ id: 'x', text: 'ok' }], melt: {} } },
    audio: { synth: { chime() {}, bell() {}, pluck() {} } }, akkordiy: { talking: false }, dev: false, silent: true,
  };
  const stage = mk('div'); stage.closest = () => null;
  const step = { targets, rounds, label, prompt: { id: 'p', text: 'p' } };
  const p = run(stage, step, app, ui);
  for (let i = 0; i < 50 && !timers.length; i++) await new Promise((r) => setTimeout(r, 5));
  const btn = () => findAll(stage, (e) => String(e.attrs?.class ?? e.className).includes('pl-done'))[0];
  return { p, timers, subs, btn, IDLE_MS, idle: () => idle, ui, explain: () => explain, stage };
}
const isHidden = (b) => (b.hidden !== undefined ? b.hidden : b.attrs?.hidden === '') === true;
const fire = (subs, freq) => subs.forEach((f) => f({ freq, tMs: 0 }));

test('melt: микрофон ок и тишина 20 с → «Получилось ✓» и подсказка', async () => {
  const t = await setup();
  assert.equal(isHidden(t.btn()), true, 'сначала кнопки нет');
  const idle = t.timers.filter((x) => x.on && x.ms === t.IDLE_MS).pop();
  assert.ok(idle, 'есть таймер простоя на 20 с');
  idle.fn(); await new Promise((r) => setTimeout(r, 5));
  assert.equal(isHidden(t.btn()), false, 'кнопка видна');
  assert.equal(t.idle(), 1);
});
test('melt: три неверные ноты на одной льдинке → «Получилось ✓»', async () => {
  const t = await setup();
  assert.equal(isHidden(t.btn()), true);
  for (let i = 0; i < 2; i++) fire(t.subs, 196); // G3 вместо E4
  assert.equal(isHidden(t.btn()), true, 'после двух ещё нет');
  fire(t.subs, 196);
  assert.equal(isHidden(t.btn()), false);
});

const idleTimers = (t) => t.timers.filter((x) => x.ms === t.IDLE_MS);
const tick = () => new Promise((r) => setTimeout(r, 5));
const floeLabel = (t) => findAll(t.stage, (e) => String(e.attrs?.class ?? e.className).includes('mt-floe-label'))[0]?.textContent;
const hidden = (t) => isHidden(t.btn());
const finishMelt = (t) => t.timers.filter((x) => x.ms === 760).forEach((x) => x.fn());

test('melt: таймер простоя гасится при таянии и заводится заново на следующей льдинке', async () => {
  const t = await setup({ rounds: 3 });
  const first = idleTimers(t).at(-1);
  fire(t.subs, 330); // E4 — верная нота
  first.fn(); await tick();
  assert.equal(hidden(t), true, 'просроченный таймер прежней льдинки ничего не делает');
  finishMelt(t);
  const next = idleTimers(t).at(-1);
  assert.notEqual(next, first, 'для новой льдинки заведён новый таймер');
  next.fn(); await tick();
  assert.equal(hidden(t), false, 'новый таймер работает');
});

test('melt: карточка объяснения ставит отсчёт на паузу; после «Понятно» — заново 20 с', async () => {
  const t = await setup();
  const old = idleTimers(t).at(-1), n = idleTimers(t).length;
  t.explain().pause();
  old.fn(); await tick(); // сработавший во время карточки вызов, выполнившийся после неё
  assert.equal(hidden(t), true, 'кнопка не появляется сразу после «Понятно»');
  t.explain().resume();
  const fresh = idleTimers(t);
  assert.equal(fresh.length, n + 1, 'после резюме заведён новый отсчёт');
  old.fn(); await tick();
  assert.equal(hidden(t), true, 'старый таймер так и остаётся пустым');
  fresh.at(-1).fn(); await tick();
  assert.equal(hidden(t), false, 'через 20 с кнопка появляется');
});

test('melt: счётчик промахов обнуляется на каждой льдинке', async () => {
  const t = await setup({ rounds: 3 });
  fire(t.subs, 196); fire(t.subs, 196);
  fire(t.subs, 330); finishMelt(t);
  fire(t.subs, 196); fire(t.subs, 196);
  assert.equal(hidden(t), true, 'два промаха на новой льдинке — ещё не повод');
  fire(t.subs, 196);
  assert.equal(hidden(t), false);
});

test('melt: «Получилось ✓» засчитывает цель и переходит к следующей, в том числе с ладом', async () => {
  const t = await setup({ targets: ['2-1', '1-0'], rounds: 3 });
  const before = floeLabel(t);
  assert.ok(['1', '2'].includes(before));
  fire(t.subs, 196); fire(t.subs, 196); fire(t.subs, 196);
  assert.equal(hidden(t), false);
  t.btn().click(); finishMelt(t);
  assert.notEqual(floeLabel(t), before, 'цель сменилась: прежняя засчитана');
});
