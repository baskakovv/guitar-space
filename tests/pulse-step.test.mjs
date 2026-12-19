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
  const said = [], cancels = [], subs = []; let alive = true, next = false, s = emptyState(), result = null;
  const app = { dev: false, silent: true, today: () => '2026-12-18', content: { common }, progress: { get: () => s, update: (f) => { s = f(s); } },
    audio: { ctx: { currentTime: 0 }, synth: { click() {}, chime() {}, cancel() {} } }, akkordiy: { talking: false },
    mic: { state: 'ok', on: (k, f) => { subs.push([k, f]); return () => {}; }, mute() {}, unmute() {}, listening() {} } };
  const binds = [];
  const ui = { alive: () => alive, hotkeys: { bind: (a) => { binds.push(a); return () => { const i = binds.indexOf(a); if (i >= 0) binds.splice(i, 1); }; } }, layout() {}, pose() {}, showDadTip() {}, onExplain() {}, cue() {},
    onCancel: (f) => cancels.push(f), later: (ms, f) => setTimeout(() => { if (alive) f(); }, ms), say: async (l) => { said.push(l?.id); }, setNext: () => { next = true; return Promise.resolve(); } };
  const stage = document.createElement('div');
  const { run } = await import('../app/js/steps/pulse.js');
  run(stage, { type: 'pulse', action: 'tap', beats: 4, tempo: 600, prompt: { id: 'p', text: 'p' }, ...step }, app, ui).then((r) => { result = r; });
  await tick(1);
  const heart = () => cls(stage, 'pulse-heart')[0];
  return { stage, said, next: () => next, result: () => result, space: (ts = performance.now()) => { for (let i = binds.length - 1; i >= 0; i--) { const f = binds[i].tap; if (f && f(ts) !== false) return true; } return false; },
    tap: (ts = performance.now()) => heart().listeners.pointerdown.forEach((f) => f({ preventDefault() {}, timeStamp: ts })),
    onset: (tMs) => subs.filter(([k]) => k === 'onset').forEach(([, f]) => f({ freq: null, tMs, rms: 0.2 })), btn: () => cls(stage, 'pulse-restart')[0], counting: () => cls(stage, 'cnt').length > 0, cancel: () => { alive = false; cancels.splice(0).forEach((f) => f()); } };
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

/** Дождаться конца счёта и стучать по сердцу k раз на удар. */
async function play(t, k, { mic = false } = {}) {
  await until(() => t.counting()); await until(() => !t.counting(), 4000);
  for (let b = 0; b < 4; b++) { for (let j = 0; j < k; j++) { const now = performance.now(); t.tap(now); if (mic) t.onset(now + 15); await tick(100 / k - 2); } }
}
test('пульс «хлопай»: стук по сердцу, который слышит и микрофон, считается один раз', async () => {
  const t = await start({ action: 'clap', tempo: 600 });
  try { await play(t, 1, { mic: true }); await until(() => t.next(), 6000); await tick(20); assert.equal(t.result()?.score, 1, 'ровно, а не «вдвое больше»'); } finally { t.cancel(); }
});
test('пульс: «пулемёт» (вдвое чаще) — не 0,6, а заметно меньше', async () => {
  const t = await start({ action: 'tap', tempo: 600 });
  try {
    await play(t, 2); // первая попытка
    await play(t, 2); // вторая (после «давай ещё раз»)
    await until(() => t.next(), 8000); await tick(20);
    assert.ok(t.result() && t.result().score < 0.5, `счёт ${t.result()?.score}`);
  } finally { t.cancel(); }
});

test('пульс: Пробел на клавиатуре стучит как касание сердца; во время счёта глотается', async () => {
  const t = await start({ action: 'tap', tempo: 600 });
  try {
    await until(() => t.counting()); assert.equal(t.space(), true, 'счёт: Пробел наш, ничего не останавливает');
    await until(() => !t.counting(), 4000);
    for (let b = 0; b < 4; b++) { t.space(performance.now()); await tick(98); }
    await until(() => t.next(), 6000); await tick(20);
    assert.equal(t.result()?.score, 1);
    assert.equal(t.space(), false, 'шаг кончился — Пробел снова «Дальше»');
  } finally { t.cancel(); }
});
