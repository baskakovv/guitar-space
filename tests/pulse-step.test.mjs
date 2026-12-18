// Шаг «Сердце корабля» (app/js/steps/pulse.js): кнопка «⟲ Заново» во время счёта и игры.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDom, findAll } from './fixtures/fake-dom.mjs';
import { emptyState } from '../app/js/store/progress.js';

const common = JSON.parse(readFileSync('app/content/common.json', 'utf8'));
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 4000) => { const t = performance.now(); while (!f()) { if (performance.now() - t > ms) throw new Error(`не дождались: ${f}`); await tick(2); } };
const cls = (root, c) => findAll(root, (e) => String(e.className).split(' ').includes(c));

async function start(step) {
  fakeDom();
  const said = [], cancels = []; let alive = true, next = false, s = emptyState();
  const app = { dev: false, silent: true, today: () => '2026-12-18', content: { common }, progress: { get: () => s, update: (f) => { s = f(s); } },
    audio: { ctx: { currentTime: 0 }, synth: { click() {}, chime() {}, cancel() {} } }, akkordiy: { talking: false },
    mic: { state: 'ok', on: () => () => {}, mute() {}, unmute() {}, listening() {} } };
  const ui = { alive: () => alive, hotkeys: { bind: () => () => {} }, layout() {}, pose() {}, showDadTip() {}, onExplain() {}, cue() {},
    onCancel: (f) => cancels.push(f), later: (ms, f) => setTimeout(() => { if (alive) f(); }, ms), say: async (l) => { said.push(l?.id); }, setNext: () => { next = true; return new Promise(() => {}); } };
  const stage = document.createElement('div');
  const { run } = await import('../app/js/steps/pulse.js');
  run(stage, { type: 'pulse', action: 'tap', beats: 4, tempo: 600, prompt: { id: 'p', text: 'p' }, ...step }, app, ui);
  await tick(1);
  return { stage, said, next: () => next, btn: () => cls(stage, 'pulse-restart')[0], counting: () => cls(stage, 'cnt').length > 0, cancel: () => { alive = false; cancels.splice(0).forEach((f) => f()); } };
}

test('пульс: «⟲ Заново» видна во время счёта и игры, нажали — счёт с начала без реплик', async () => {
  const t = await start({});
  try {
    await until(() => t.counting()); assert.equal(t.btn().hidden, false);
    await until(() => !t.counting()); // идёт игра
    const said = t.said.length;
    t.btn().listeners.click.forEach((f) => f()); await until(() => t.counting(), 1000);
    assert.equal(t.said.length, said, 'без реплик');
    await until(() => t.next(), 6000); assert.equal(t.btn().hidden, true, 'шаг кончился — кнопки нет');
  } finally { t.cancel(); }
});
