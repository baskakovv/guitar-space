// Конец шага плеера и звук: «готово» не режет хвосты, выход/«Назад»/«Ещё раз» режет всё и сокращает глушение микрофона.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeProgress } from '../app/js/store/app-progress.js';

const made = [];
class FakeEl {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.listeners = {}; this.style = { removeProperty() {}, setProperty() {} }; this.dataset = {}; this.children = []; this.hidden = false; this.textContent = ''; this.className = '';
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; made.push(this); }
  setAttribute(k, v) { this.attrs[k] = v; if (k === 'hidden') this.hidden = true; }
  addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }
  append(...k) { this.children.push(...k); }
  replaceChildren(...k) { this.children = k; }
  remove() {}
  click() { (this.listeners.click ?? []).forEach((f) => f({ target: this })); this.onclick?.(); }
  querySelector() { return new FakeEl('x'); }
  getBoundingClientRect() { return {}; }
}
globalThis.document = { createElement: (t) => new FakeEl(t), createElementNS: (n, t) => new FakeEl(t), body: new FakeEl('body'), addEventListener() {}, removeEventListener() {} };
const { playLesson } = await import('../app/js/ui/lesson-player.js');
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const storage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

function makeApp(extra = {}) {
  const calls = [];
  const app = {
    progress: makeProgress(storage()), silent: true, dev: false, today: () => '2026-12-12',
    content: { lesson: async () => null, common: { idle: [{ id: 'C-x-1', text: 'a' }], levelUp: [{ id: 'C-x-2', text: 'l' }], planetDone: [{ id: 'C-x-3', text: 'p' }], stepFailed: { id: 'C-x-4', text: 'f' } },
      planets: { planets: [{ id: 'pl', lessons: ['X1', 'X9'] }] } },
    voice: { stop() {} }, akkordiy: { pose() {}, say: async () => {}, clear() {} },
    audio: { ctx: { currentTime: 10 }, synth: { cancel: (...a) => calls.push(a) } },
    mic: { mute() {}, unmute() {} },
    ...extra,
  };
  return { app, calls };
}
const lesson = { id: 'X1', planet: 'pl', title: 't', kind: 'new', steps: [{ type: 'a', block: 'ritual' }, { type: 'a', block: 'ritual' }] };

test('конец шага «готово»: cancel(now + 0,4), хвосты не режем, глушение микрофона не трогаем', async () => {
  made.length = 0;
  const { app, calls } = makeApp(); app.content.lesson = async () => lesson;
  app.muteState = { until: performance.now() + 5000, timer: 0 };
  const until0 = app.muteState.until;
  await playLesson('X1', { el: new FakeEl('div'), loadStep: () => ({ run: async () => ({ score: 1 }) }) }, app);
  assert.ok(calls.length >= 1);
  for (const c of calls) { assert.equal(c.length, 1); assert.ok(Math.abs(c[0] - 10.4) < 1e-9); }
  assert.equal(app.muteState.until, until0);
  clearTimeout(app.muteState.timer);
});

test('выход из шага: жёсткая cancel() без аргумента и глушение сокращено до ~400 мс', async () => {
  made.length = 0;
  const { app, calls } = makeApp(); app.content.lesson = async () => lesson;
  app.muteState = { until: performance.now() + 5000, timer: 0 };
  const p = playLesson('X1', { el: new FakeEl('div'), loadStep: () => ({ run: () => new Promise(() => {}) }) }, app);
  await tick(30);
  made.find((e) => e.attrs['aria-label'] === 'Домой').listeners.click[0]();
  await p;
  assert.ok(calls.some((c) => c.length === 0), 'cancel() без аргумента');
  assert.ok(app.muteState.until - performance.now() <= 450, 'глушение сокращено');
  clearTimeout(app.muteState.timer);
});

test('нет synth или currentTime: конец шага не падает', async () => {
  made.length = 0;
  const { app } = makeApp({ audio: {} }); app.content.lesson = async () => lesson;
  const r = await playLesson('X1', { el: new FakeEl('div'), loadStep: () => ({ run: async () => ({ score: 1 }) }) }, app);
  assert.equal(r.left, false);
});
